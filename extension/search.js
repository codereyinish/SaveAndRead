// The search page: embeds any saves still missing a vector, then ranks your
// saves by how close in meaning they are to what you type.
import { embedSaves, openVectors, putVectors, idb, pieces } from "./embed.js";

const text = document.getElementById("text");
const button = document.getElementById("search");
const status = document.getElementById("status");
const results = document.getElementById("results");
const more = document.getElementById("more");
const sources = document.getElementById("sources");

// The model runs in worker.js, a second thread, so the page never waits on
// it. embed() has the model's own shape, texts in and { data, dims } out,
// so embedSaves() and the search use it as before. The options are the
// worker's own: mean pooling, normalized.
const worker = new Worker("worker.js", { type: "module" });
// If the worker can't start, say so, rather than "Loading the model…" forever.
worker.onerror = (e) => (status.textContent = `Couldn't load the model: ${e.message}`);
const waiting = new Map(); // request id → its promise's resolve and reject
let nextId = 0;
const embed = (input) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, input });
  });

const started = performance.now();
await new Promise((ready) => {
  worker.onmessage = ({ data }) => {
    if (data.ready) return ready();
    if (data.progress) {
      const p = data.progress;
      if (p.status === "progress") status.textContent = `Downloading ${p.file}: ${Math.round(p.progress)}%`;
      return;
    }
    const { resolve, reject } = waiting.get(data.id);
    waiting.delete(data.id);
    data.error ? reject(new Error(data.error)) : resolve(data);
  };
});
status.textContent = `Model ready in ${((performance.now() - started) / 1000).toFixed(1)} s.`;
button.disabled = false;

// Saves and their vectors, read once embedding is done so each search
// doesn't reload them. A search during embedding reads what is stored so far.
let library = null;
const TOP = 10; // results shown at a time
// The last search's saves, split by source, each best first.
let ranked = { linkedin: [], youtube: [] };
let source = "linkedin"; // the tab shown: "linkedin" or "youtube"
let lastQuery = null; // the last search's vector, to find each post's answer
const db = await openVectors();

button.addEventListener("click", run);
more.addEventListener("click", showMore);
text.addEventListener("keydown", (e) => e.key === "Enter" && run());

// LinkedIn · YouTube: shows that source's ranking from the last search.
// Nothing is searched again; a new search keeps the chosen tab.
sources.addEventListener("click", (e) => {
  const choice = e.target.closest("button");
  if (!choice) return;
  source = choice.dataset.source;
  for (const b of sources.children) b.setAttribute("aria-pressed", b === choice);
  results.replaceChildren();
  showMore();
});

// Saves enriched since the last import are usually embedded already, by the
// invisible page background.js opens; this catches any it missed. The lock
// is shared by every page of the extension: if that page is still embedding,
// this waits for it, then finds nothing left, instead of doing the same saves.
await moveEmbeddingsOffSaves();
await navigator.locks.request("embedding", embedMissing);
library = await loadLibrary();

// Opened from the popup's search box: run what was typed there.
const q = new URLSearchParams(location.search).get("q");
if (q) {
  text.value = q;
  run();
}

async function embedMissing() {
  const { saves = {} } = await chrome.storage.local.get("saves");
  const ready = status.textContent;
  const count = await embedSaves(embed, db, saves, markEmbedded, (done, total) => {
    status.textContent = `Embedding your saves: ${done} / ${total}`;
  });
  status.textContent = count ? `${ready} Embedded ${count} saves.` : ready;
}

// Re-read saves just before writing, so a playlist stored meanwhile isn't lost.
async function markEmbedded(keys) {
  const { saves: latest = {} } = await chrome.storage.local.get("saves");
  for (const key of keys) if (latest[key]) latest[key].embedded = true;
  await chrome.storage.local.set({ saves: latest });
}

// One-time clean-up: earlier versions kept the numbers on each save or under
// an `embeddings` key in chrome.storage.local. Move them into IndexedDB.
async function moveEmbeddingsOffSaves() {
  const { saves = {}, embeddings = {} } = await chrome.storage.local.get(["saves", "embeddings"]);
  const keys = Object.keys(saves).filter((k) => saves[k].embedding);
  const entries = [
    ...Object.entries(embeddings),
    ...keys.map((k) => [k, saves[k].embedding]),
  ].map(([key, numbers]) => [key, Float32Array.from(numbers)]);
  if (!entries.length) return;
  await putVectors(db, entries);
  for (const key of keys) {
    saves[key].embedded = true;
    delete saves[key].embedding;
  }
  await chrome.storage.local.set({ saves });
  await chrome.storage.local.remove("embeddings");
}

async function loadLibrary() {
  const { saves = {} } = await chrome.storage.local.get("saves");
  const store = db.transaction("vectors").objectStore("vectors");
  const [keys, vectors] = await Promise.all([idb(store.getAllKeys()), idb(store.getAll())]);
  return { saves, vectors: new Map(keys.map((key, i) => [key, vectors[i]])) };
}

async function run() {
  if (!text.value.trim()) return;
  // e5 was trained with a prefix: "query: " for what you search with,
  // "passage: " for what gets searched. Leaving it out lowers accuracy.
  const input = `query: ${text.value.trim()}`;
  // mean pooling: one vector per token, averaged into one for the whole text.
  // normalize: scale it to length 1, so comparing two texts is a plain dot product.
  const output = await embed(input, { pooling: "mean", normalize: true });
  const query = output.data;
  lastQuery = query;

  // Score every embedded save by its dot product with the query: closer to 1
  // means closer in meaning. Keep them all, best first, split into one
  // ranking per source, and show TOP at a time.
  const { saves, vectors } = library ?? (await loadLibrary());
  const all = [...vectors]
    .filter(([key]) => saves[key])
    .map(([key, vector]) => ({ save: saves[key], ...best(query, vector) }))
    .sort((a, b) => b.score - a.score);
  ranked = {
    linkedin: all.filter(({ save }) => save.source === "linkedin"),
    youtube: all.filter(({ save }) => save.source === "youtube"),
  };

  results.replaceChildren();
  showMore();
}

// Adds the next TOP results below the ones shown, from the open tab's ranking.
function showMore() {
  const next = ranked[source].slice(results.children.length, results.children.length + TOP);
  const rows = next.map(({ save, score }) => resultRow(save, score));
  results.append(...rows);
  more.hidden = results.children.length >= ranked[source].length;
  markAnswers(next, rows);
}

// In each post shown, marks the sentence that best answers the search: the
// sentences of the post's best piece are embedded now, for the rows on screen
// only, in one batch, and scored against the query like the posts were.
// It runs after the rows are drawn, so the results don't wait for it.
async function markAnswers(next, rows) {
  const query = lastQuery;
  const posts = next.map((result, i) => ({ ...result, row: rows[i] })).filter(({ save }) => save.type === "post");
  const sentences = posts.map(({ save, piece }) => sentencesOf(pieces(save.text)[piece] ?? save.text));
  if (!sentences.flat().length) return;
  const output = await embed(sentences.flat().map((s) => `passage: ${s}`), { pooling: "mean", normalize: true });
  const size = output.dims[1];
  let r = 0;
  posts.forEach(({ row, score: pieceScore }, j) => {
    let top = -Infinity;
    let answer = null;
    for (const sentence of sentences[j]) {
      const score = dot(query, output.data.subarray(r * size, ++r * size));
      if (score > top) [top, answer] = [score, sentence];
    }
    // Marked only if that sentence matches the search better than its whole
    // piece does: a question about a detail has one sentence that says it,
    // while a topic is spread over the piece, and its "best" sentence is
    // just a short line full of the query's words ("Save this for your AI
    // engineering journey"), so nothing is marked.
    if (answer && top > pieceScore) row.markAnswer(answer);
  });
}

// A piece's sentences: cut after ". ", "! " or "? " and at line breaks, so
// each list item is its own. Bits under 6 words ("1.", "Run it: Inference,
// evaluation") are too short to be an answer and are left out.
function sentencesOf(text) {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 6);
}


// A LinkedIn post keeps a list of vectors, one per piece: it scores as its
// best piece, so a match anywhere in the post counts, and that piece is kept
// to look for the answer in. A video has one vector. (A bare list is how
// posts were kept before PIECES_VERSION, until they are embedded again.)
function best(query, vector) {
  const list = vector.pieces ?? (Array.isArray(vector) ? vector : null);
  if (!list) return { score: dot(query, vector), piece: 0 };
  const scores = list.map((v) => dot(query, v));
  const piece = scores.indexOf(Math.max(...scores));
  return { score: scores[piece], piece };
}

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

// One result: the video's thumbnail and title, linking to the video on its
// own (not inside a playlist), its channel, and the score.
function resultRow(save, score) {
  if (save.source === "linkedin") return linkedinRow(save, score);
  const row = document.createElement("li");

  const thumbLink = document.createElement("a");
  thumbLink.href = save.url;
  thumbLink.target = "_blank";
  const thumb = document.createElement("img");
  thumb.className = "thumb";
  thumb.alt = "";
  thumb.src = `https://i.ytimg.com/vi/${save.id}/mqdefault.jpg`;
  thumbLink.append(thumb);

  const title = document.createElement("a");
  title.className = "title";
  title.href = save.url;
  title.target = "_blank";
  title.textContent = save.title || save.url;

  const channel = document.createElement("div");
  channel.className = "channel";
  channel.textContent = save.channel;

  const body = document.createElement("div");
  body.className = "body";
  body.append(title, channel);

  const value = document.createElement("span");
  value.className = "score";
  value.textContent = score.toFixed(2);

  row.append(thumbLink, body, value);
  return row;
}

// A LinkedIn result, as a card: no thumbnail. A post shows its author,
// linking to the post on LinkedIn, the day it was published, and its text
// split into paragraphs at its blank lines, each keeping its own line breaks.
// It opens cut to PREVIEW characters, ending "… see more"; opened, it ends
// "see less" and a link to the post. The sentence that best answers the
// search is marked; collapsed, if it lies past the cut, it is quoted below. A saved link shows its title, linking
// to it, and its website.
const PREVIEW = 250;

function linkedinRow(save, score) {
  const row = document.createElement("li");
  row.className = "linkedin";

  const title = document.createElement("a");
  title.className = "title";
  title.href = save.url;
  title.target = "_blank";
  title.textContent = (save.type === "post" ? save.author : save.title) || save.url;

  const channel = document.createElement("div");
  channel.className = "channel";
  channel.textContent = save.type === "post" ? `LinkedIn post · ${dayOf(save.published)}` : `LinkedIn link · ${save.site}`;

  const body = document.createElement("div");
  body.className = "body";
  body.append(title, channel);

  if (save.type === "post") {
    const post = document.createElement("div");
    post.className = "post";
    const cut = save.text.length > PREVIEW;
    let open = false;
    let answer = null; // the sentence markAnswers() finds, once it has
    const show = () => {
      // Cut at the last space before PREVIEW, so no word is split.
      const end = save.text.lastIndexOf(" ", PREVIEW);
      const text = open || !cut ? save.text : save.text.slice(0, end > 0 ? end : PREVIEW).trimEnd();
      const paragraphs = text.split(/\n\s*\n/).map((t) => {
        const p = document.createElement("p");
        fill(p, t.trim(), answer);
        return p;
      });
      post.replaceChildren(...paragraphs);
      if (cut) {
        const toggle = document.createElement("button");
        toggle.className = "see-more";
        toggle.textContent = open ? "see less" : "see more";
        toggle.addEventListener("click", () => {
          open = !open;
          show();
        });
        if (open) {
          const link = document.createElement("a");
          link.className = "open";
          link.href = save.url;
          link.target = "_blank";
          link.textContent = "Open on LinkedIn ↗";
          post.append(toggle, link);
        } else {
          paragraphs.at(-1).append("… ", toggle);
        }
      }
      // Collapsed, an answer past the cut is quoted under the opening.
      if (answer && !text.includes(answer)) {
        const quote = document.createElement("p");
        quote.className = "answer";
        fill(quote, answer, answer);
        post.append(quote);
      }
    };
    row.markAnswer = (sentence) => {
      answer = sentence;
      show();
    };
    show();
    body.append(post);
  }

  const value = document.createElement("span");
  value.className = "score";
  value.textContent = score.toFixed(2);

  row.append(body, value);
  return row;
}

// A paragraph's text, with the answer in it marked like a highlighter pen.
function fill(p, text, answer) {
  const at = answer ? text.indexOf(answer) : -1;
  if (at < 0) {
    p.textContent = text;
    return;
  }
  const mark = document.createElement("mark");
  mark.textContent = answer;
  p.append(text.slice(0, at), mark, text.slice(at + answer.length));
}

// "2024-05-17" as "17 May 2024". Read as local midnight, so the day
// doesn't shift with the time zone.
function dayOf(date) {
  return new Date(`${date}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
