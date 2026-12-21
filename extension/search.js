// The search page: embeds any saves still missing a vector, then ranks your
// saves by how close in meaning they are to what you type.
import { embedSaves, openVectors, putVectors, idb, pieces } from "./embed.js";

const text = document.getElementById("text");
const button = document.getElementById("search");
const status = document.getElementById("status");
const results = document.getElementById("results");
const more = document.getElementById("more");
const sources = document.getElementById("sources");
const progress = document.getElementById("progress");
const bar = document.getElementById("bar");

// The status line: what the page is doing now, green once something is done.
function say(message, kind = "") {
  status.textContent = message;
  status.className = kind;
}

// The bar under the tabs, filled to `share` (0 to 1). finishBar() fills it
// and fades it out.
function fillBar(share) {
  progress.hidden = false;
  progress.classList.remove("fade");
  bar.style.width = `${Math.round(share * 100)}%`;
}
function finishBar() {
  bar.style.width = "100%";
  progress.classList.add("fade");
  setTimeout(() => (progress.hidden = true), 600);
}

// The model runs in worker.js, a second thread, so the page never waits on
// it. embed() has the model's own shape, texts in and { data, dims } out,
// so embedSaves() and the search use it as before. The options are the
// worker's own: mean pooling, normalized.
const worker = new Worker("worker.js", { type: "module" });
// If the worker can't start, say so, rather than "Loading the model…" forever.
worker.onerror = (e) => {
  progress.hidden = true;
  say(`Couldn't load the model: ${e.message || "the worker could not start"}`, "error");
};
const waiting = new Map(); // request id → its promise's resolve and reject
let nextId = 0;
const embed = (input) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, input });
  });

// Loading: the bar slides while the model loads from the browser's cache;
// the first time, while it downloads, it fills with the percentage so far.
const files = new Map(); // file → { loaded, total } bytes
say("Loading the search model…");
progress.hidden = false;
progress.classList.add("loading");
await new Promise((ready) => {
  worker.onmessage = ({ data }) => {
    if (data.ready) {
      progress.classList.remove("loading");
      return ready();
    }
    if (data.failed) {
      progress.hidden = true;
      return say(`Couldn't load the model: ${data.failed}`, "error");
    }
    if (data.progress) {
      const p = data.progress;
      if (p.status === "progress" && p.total) {
        files.set(p.file, { loaded: p.loaded, total: p.total });
        const all = [...files.values()];
        const share = all.reduce((sum, f) => sum + f.loaded, 0) / all.reduce((sum, f) => sum + f.total, 0);
        progress.classList.remove("loading");
        fillBar(share);
        say(`Downloading the search model (first time only)… ${Math.round(share * 100)}%`);
      }
      return;
    }
    const { resolve, reject } = waiting.get(data.id);
    waiting.delete(data.id);
    data.error ? reject(new Error(data.error)) : resolve(data);
  };
});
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
  button.classList.remove("busy");
}

// After a search, how many of each source were ranked.
function summary() {
  const { linkedin, youtube } = ranked;
  return `✓ Ranked ${linkedin.length.toLocaleString()} LinkedIn saves and ${youtube.length.toLocaleString()} videos by meaning`;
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

// Saves still missing a vector are embedded first, with the bar filling as
// they go; then a green tick says search is ready.
async function embedMissing() {
  const { saves = {} } = await chrome.storage.local.get("saves");
  const count = await embedSaves(embed, db, saves, markEmbedded, (finished, total) => {
    say("Getting your new saves ready for search…");
    fillBar(finished / total);
  });
  if (!progress.hidden) finishBar();
  say(count ? "✓ All saves ready" : "✓ Ready to search", "done");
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

// Each search gets a number; a search started meanwhile makes it stop, so
// an older, slower search never draws over a newer one.
let searches = 0;

async function run() {
  if (!text.value.trim()) return;
  const id = ++searches;
  button.classList.add("busy");
  say("Reading your question…");
  // e5 was trained with a prefix: "query: " for what you search with,
  // "passage: " for what gets searched. Leaving it out lowers accuracy.
  const input = `query: ${text.value.trim()}`;
  // mean pooling: one vector per token, averaged into one for the whole text.
  // normalize: scale it to length 1, so comparing two texts is a plain dot product.
  const output = await embed(input, { pooling: "mean", normalize: true });
  const query = output.data;
  if (id !== searches) return;
  lastQuery = query;

  // Score every embedded save by its dot product with the query: closer to 1
  // means closer in meaning. Keep them all, best first, split into one
  // ranking per source, and show TOP at a time.
  const { saves, vectors } = library ?? (await loadLibrary());
  say(`Comparing with ${vectors.size.toLocaleString()} saves…`);
  await new Promise(requestAnimationFrame); // let that line show first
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
  button.classList.remove("busy");
}

// After a search, how many of each source were ranked.
function summary() {
  const { linkedin, youtube } = ranked;
  return `✓ Ranked ${linkedin.length.toLocaleString()} LinkedIn saves and ${youtube.length.toLocaleString()} videos by meaning`;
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
  if (!sentences.flat().length) return say(summary(), "done");
  say("Finding the answer in each post…");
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
  if (query === lastQuery) say(summary(), "done");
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
