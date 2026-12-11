// Turns text into an embedding: 384 numbers that stand for what the text means.
// The model runs inside this page, on your machine. Its weights (~118 MB)
// download from Hugging Face the first time and the browser caches them.
import { pipeline, env } from "./lib/transformers.min.js";

const MODEL = "Xenova/multilingual-e5-small";

// Load the engine from our own lib/ folder; by default the library would
// fetch it from a CDN, and extensions may not run code from the internet.
env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = {
  mjs: chrome.runtime.getURL("lib/ort-wasm-simd-threaded.mjs"),
  wasm: chrome.runtime.getURL("lib/ort-wasm-simd-threaded.wasm"),
};
// Several threads need a cross-origin-isolated page, which an extension page isn't.
env.backends.onnx.wasm.numThreads = 1;

const text = document.getElementById("text");
const button = document.getElementById("search");
const status = document.getElementById("status");
const results = document.getElementById("results");
const more = document.getElementById("more");

// "q8" = the 8-bit version of the weights: 118 MB instead of 470 MB, nearly the same quality.
const started = performance.now();
const embed = await pipeline("feature-extraction", MODEL, {
  dtype: "q8",
  device: "wasm",
  progress_callback: (p) => {
    if (p.status === "progress") status.textContent = `Downloading ${p.file}: ${Math.round(p.progress)}%`;
  },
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

// Each enriched save gets its 384 numbers, kept in IndexedDB by the save's
// "source:id": it stores them as raw numbers with no 10 MB cap, and
// chrome.storage.local stays light for the popup and background, which read
// every save. The save itself only gets `embedded: true`. Only enriched saves:
// one embedded from its title alone would never be redone once its description
// arrived. A save is embedded again when re-importing has dropped its flag, or
// when its vector is missing, since the browser may clear IndexedDB when the
// disk is full; the saves stay the source the vectors are rebuilt from.
const EMBED_BATCH = 32;
await moveEmbeddingsOffSaves();
await embedSaves();
library = await loadLibrary();

// Opened from the popup's search box: run what was typed there.
const q = new URLSearchParams(location.search).get("q");
if (q) {
  text.value = q;
  run();
}

async function embedSaves() {
  const { saves = {} } = await chrome.storage.local.get("saves");
  const stored = new Set(await idb(db.transaction("vectors").objectStore("vectors").getAllKeys()));
  const keys = Object.keys(saves).filter((k) => saves[k].enriched && (!saves[k].embedded || !stored.has(k)));
  const ready = status.textContent;

  for (let i = 0; i < keys.length; i += EMBED_BATCH) {
    status.textContent = `Embedding your saves: ${i} / ${keys.length}`;
    const batch = keys.slice(i, i + EMBED_BATCH);
    const output = await embed(batch.map((k) => passage(saves[k])), { pooling: "mean", normalize: true });
    // One flat list of batch × 384 numbers; row j is save j's vector.
    const size = output.dims[1];
    await putVectors(batch.map((key, j) => [key, output.data.slice(j * size, (j + 1) * size)]));

    // Re-read saves just before writing, so a playlist stored meanwhile isn't lost.
    const { saves: latest = {} } = await chrome.storage.local.get("saves");
    for (const key of batch) if (latest[key]) latest[key].embedded = true;
    await chrome.storage.local.set({ saves: latest });
  }
  status.textContent = keys.length ? `${ready} Embedded ${keys.length} saves.` : ready;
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
  await putVectors(entries);
  for (const key of keys) {
    saves[key].embedded = true;
    delete saves[key].embedding;
  }
  await chrome.storage.local.set({ saves });
  await chrome.storage.local.remove("embeddings");
}

// IndexedDB storage for the vectors: one table, "vectors", save key →
// Float32Array. It only keeps them; run() does the comparing.
function openVectors() {
  const request = indexedDB.open("saveandread", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("vectors");
  return idb(request);
}

function putVectors(entries) {
  const tx = db.transaction("vectors", "readwrite");
  for (const [key, vector] of entries) tx.objectStore("vectors").put(vector, key);
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

async function loadLibrary() {
  const { saves = {} } = await chrome.storage.local.get("saves");
  const store = db.transaction("vectors").objectStore("vectors");
  const [keys, vectors] = await Promise.all([idb(store.getAllKeys()), idb(store.getAll())]);
  return { saves, vectors: new Map(keys.map((key, i) => [key, vectors[i]])) };
}

// IndexedDB answers with events; this turns one request into a promise.
function idb(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// What a save means, as e5 reads it: title, channel and the start of the
// description. The rest of a description is mostly links and sponsors.
function passage(save) {
  const parts = [save.title, save.channel, (save.description || "").slice(0, 300)];
  return `passage: ${parts.filter(Boolean).join("\n")}`;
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
