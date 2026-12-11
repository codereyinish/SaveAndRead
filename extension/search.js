// The search page: embeds any saves still missing a vector, then ranks your
// saves by how close in meaning they are to what you type.
import { loadModel, embedSaves, openVectors, putVectors, idb } from "./embed.js";

const text = document.getElementById("text");
const button = document.getElementById("search");
const status = document.getElementById("status");
const results = document.getElementById("results");
const more = document.getElementById("more");

const started = performance.now();
const embed = await loadModel((p) => {
  if (p.status === "progress") status.textContent = `Downloading ${p.file}: ${Math.round(p.progress)}%`;
});
status.textContent = `Model ready in ${((performance.now() - started) / 1000).toFixed(1)} s.`;
button.disabled = false;

// Saves and their vectors, read once embedding is done so each search
// doesn't reload them. A search during embedding reads what is stored so far.
let library = null;
const TOP = 10; // results shown at a time
let ranked = []; // the last search's saves, best first
const db = await openVectors();

button.addEventListener("click", run);
more.addEventListener("click", showMore);
text.addEventListener("keydown", (e) => e.key === "Enter" && run());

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

  // Score every embedded save by its dot product with the query: closer to 1
  // means closer in meaning. Keep them all, best first, and show TOP at a time.
  const { saves, vectors } = library ?? (await loadLibrary());
  ranked = [...vectors]
    .filter(([key]) => saves[key])
    .map(([key, vector]) => ({ save: saves[key], score: dot(query, vector) }))
    .sort((a, b) => b.score - a.score);

  results.replaceChildren();
  showMore();
}

// Adds the next TOP results below the ones shown, from the same ranking.
function showMore() {
  const next = ranked.slice(results.children.length, results.children.length + TOP);
  results.append(...next.map(({ save, score }) => resultRow(save, score)));
  more.hidden = results.children.length >= ranked.length;
}


function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

// One result: the video's thumbnail and title, linking to the video on its
// own (not inside a playlist), its channel, and the score.
function resultRow(save, score) {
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
