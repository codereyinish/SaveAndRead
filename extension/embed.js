// Turns text into an embedding: 384 numbers that stand for what the text means,
// and keeps those numbers in IndexedDB. Shared by the search page and the
// invisible page that embeds new saves right after they are enriched.
// The model runs on your machine. Its weights (~118 MB) download from
// Hugging Face the first time and the browser caches them.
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

// "q8" = the 8-bit version of the weights: 118 MB instead of 470 MB, nearly the same quality.
export function loadModel(progress_callback) {
  return pipeline("feature-extraction", MODEL, { dtype: "q8", device: "wasm", progress_callback });
}

// Each enriched save gets its 384 numbers, kept in IndexedDB by the save's
// "source:id": it stores them as raw numbers with no 10 MB cap, and
// chrome.storage.local stays light for the popup and background, which read
// every save. The save itself only gets `embedded: true`. Only enriched saves:
// one embedded from its title alone would never be redone once its description
// arrived. A LinkedIn save has nothing to fetch, its text is already whole,
// so it is ready as soon as it's stored. A save is embedded again when re-importing has dropped its flag, or
// when its vector is missing, since the browser may clear IndexedDB when the
// disk is full; the saves stay the source the vectors are rebuilt from.
//
// `markEmbedded(keys)` sets that flag. The search page writes it to
// chrome.storage.local itself; the invisible page has no chrome.storage,
// so it asks background.js to.
const EMBED_BATCH = 32;

export async function embedSaves(embed, db, saves, markEmbedded, onProgress = () => {}) {
  const stored = new Set(await idb(db.transaction("vectors").objectStore("vectors").getAllKeys()));
  const keys = Object.keys(saves).filter((k) => (saves[k].enriched || saves[k].source === "linkedin") && (!saves[k].embedded || !stored.has(k)));

  for (let i = 0; i < keys.length; i += EMBED_BATCH) {
    onProgress(i, keys.length);
    const batch = keys.slice(i, i + EMBED_BATCH);
    const output = await embed(batch.map((k) => passage(saves[k])), { pooling: "mean", normalize: true });
    // One flat list of batch × 384 numbers; row j is save j's vector.
    const size = output.dims[1];
    await putVectors(db, batch.map((key, j) => [key, output.data.slice(j * size, (j + 1) * size)]));
    await markEmbedded(batch);
  }
  return keys.length;
}

// IndexedDB storage for the vectors: one table, "vectors", save key →
// Float32Array. It only keeps them; the search page does the comparing.
export function openVectors() {
  const request = indexedDB.open("saveandread", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("vectors");
  return idb(request);
}

export function putVectors(db, entries) {
  const tx = db.transaction("vectors", "readwrite");
  for (const [key, vector] of entries) tx.objectStore("vectors").put(vector, key);
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

// IndexedDB answers with events; this turns one request into a promise.
export function idb(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// What a save means, as e5 reads it: title, channel and the start of the
// description. The rest of a description is mostly links and sponsors.
// A LinkedIn post: its author and the first 1,000 characters, about 250
// tokens, well inside e5's 512; a post states its topic early, and its tail
// is mostly hashtags and "follow me". A saved link has only a title and site.
function passage(save) {
  const parts =
    save.type === "post" ? [save.author, save.text.slice(0, 1000)]
    : save.type === "link" ? [save.title, save.site]
    : [save.title, save.channel, (save.description || "").slice(0, 300)];
  return `passage: ${parts.filter(Boolean).join("\n")}`;
}
