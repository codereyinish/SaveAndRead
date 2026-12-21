// Turns text into an embedding: 384 numbers that stand for what the text means,
// and keeps those numbers in IndexedDB. Shared by the search page and the
// invisible page that embeds new saves right after they are enriched.
// The model runs on your machine. Its weights (~118 MB) download from
// Hugging Face the first time and the browser caches them.
import { pipeline, env } from "./lib/transformers.min.js";

const MODEL = "Xenova/multilingual-e5-small";

// Load the engine from our own lib/ folder; by default the library would
// fetch it from a CDN, and extensions may not run code from the internet.
// The paths are found from this file's own address rather than through
// chrome.runtime, which the search page's worker (worker.js) doesn't have.
env.allowLocalModels = false;
// Load the engine straight from lib/. With this cache on, the library copies
// it into a blob: address first, unless it sees `chrome`, which a worker
// doesn't have, and the extension may not run code from blob: addresses.
// The engine ships inside the extension, so there's nothing to cache.
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = {
  mjs: new URL("lib/ort-wasm-simd-threaded.mjs", import.meta.url).href,
  wasm: new URL("lib/ort-wasm-simd-threaded.wasm", import.meta.url).href,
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
// A LinkedIn post is cut into pieces (see pieces()) and keeps one vector per
// piece, as { version, pieces: [vector, …] } under its key; the search page
// scores it by its best piece. A post stored before the current way of
// cutting (PIECES_VERSION) is embedded again.
//
// `markEmbedded(keys)` sets that flag. The search page writes it to
// chrome.storage.local itself; the invisible page has no chrome.storage,
// so it asks background.js to.
// Passages per model call, not saves: a long post gives several. The model
// holds the page until a call ends, so a call of 8, ~1–2 s, leaves it
// responsive between calls; 32 long posts at once froze it for half a minute.
const EMBED_BATCH = 8;

export async function embedSaves(embed, db, saves, markEmbedded, onProgress = () => {}) {
  const store = db.transaction("vectors").objectStore("vectors");
  const [storedKeys, storedVectors] = await Promise.all([idb(store.getAllKeys()), idb(store.getAll())]);
  // A post counts as stored only once its pieces were cut the current way.
  const stored = new Set(storedKeys.filter((k, i) => saves[k]?.type !== "post" || storedVectors[i]?.version === PIECES_VERSION));
  const keys = Object.keys(saves).filter((k) => (saves[k].enriched || saves[k].source === "linkedin") && (!saves[k].embedded || !stored.has(k)));

  let i = 0;
  while (i < keys.length) {
    onProgress(i, keys.length);
    // Saves are added to the batch until their passages would pass EMBED_BATCH;
    // a post with more pieces than that goes in a batch of its own.
    const batch = [];
    const texts = [];
    let count = 0;
    while (i < keys.length) {
      const text = passages(saves[keys[i]]);
      const n = [text].flat().length;
      if (batch.length && count + n > EMBED_BATCH) break;
      batch.push(keys[i++]);
      texts.push(text);
      count += n;
    }
    // Every passage of the batch in one list: one per save, one per piece for a post.
    const output = await embed(texts.flat(), { pooling: "mean", normalize: true });
    // One flat list of passages × 384 numbers; row r is passage r's vector.
    const size = output.dims[1];
    let r = 0;
    const row = () => output.data.slice(r * size, ++r * size);
    await putVectors(db, batch.map((key, j) => [key, saves[key].type === "post" ? { version: PIECES_VERSION, pieces: texts[j].map(row) } : row()]));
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
// A saved link has only a title and site. A LinkedIn post gives one passage
// per piece, each with the author, so the whole post is read.
function passages(save) {
  if (save.type === "post") return pieces(save.text).map((piece) => passage([save.author, piece]));
  if (save.type === "link") return passage([save.title, save.site]);
  return passage([save.title, save.channel, (save.description || "").slice(0, 300)]);
}

function passage(parts) {
  return `passage: ${parts.filter(Boolean).join("\n")}`;
}

// A post cut into pieces of up to PIECE characters, about 250 tokens, well
// inside the 512 e5 reads at a time, so no part of the post is dropped.
// Whole paragraphs are grouped into a piece until the next one would not fit;
// a paragraph longer than PIECE is cut at its last sentence end before PIECE.
// A last piece shorter than TAIL, mostly hashtags and "follow me", joins the
// piece before it: every extra piece is one more chance for a long post to
// score high by luck.
const PIECE = 1000;
const TAIL = 200;
// Raised whenever pieces() cuts differently, so stored posts are cut again.
// 2: hashtag-only and link-only lines are left out.
export const PIECES_VERSION = 2;

// A line of only hashtags and links ("#ai #ml", "https://lnkd.in/…") says
// nothing a search should match: tags like #engineer pulled posts into
// unrelated results and were picked as answers. They are left out of what
// is embedded; the card still shows them.
const noise = (line) => /^(\s*(#\S+|https?:\/\/\S+)[\s,]*)+$/.test(line);

export function pieces(text) {
  text = text.split("\n").filter((line) => !noise(line)).join("\n");
  const out = [];
  let current = "";
  for (const paragraph of text.split(/\n\s*\n/).flatMap(splitLong)) {
    if (current && current.length + 2 + paragraph.length > PIECE) {
      out.push(current);
      current = paragraph;
    } else {
      current = current ? `${current}\n\n${paragraph}` : paragraph;
    }
  }
  if (current) out.push(current);
  if (out.length > 1 && out.at(-1).length < TAIL) {
    const tail = out.pop();
    out.push(`${out.pop()}\n\n${tail}`);
  }
  // An empty post still gets one passage, its author alone.
  return out.length ? out : [""];
}

// A paragraph longer than PIECE, in parts that each fit: cut after the last
// ". ", "! ", "? " or line break before PIECE, else the last space, so no
// sentence or word is split if it can be helped.
function splitLong(paragraph) {
  const parts = [];
  let rest = paragraph.trim();
  while (rest.length > PIECE) {
    const head = rest.slice(0, PIECE);
    const sentence = Math.max(...[". ", "! ", "? ", "\n"].map((end) => head.lastIndexOf(end)));
    const cut = sentence > 0 ? sentence + 1 : head.lastIndexOf(" ") > 0 ? head.lastIndexOf(" ") : PIECE;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}
