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
const button = document.getElementById("embed");
const status = document.getElementById("status");
const out = document.getElementById("out");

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

button.addEventListener("click", run);
text.addEventListener("keydown", (e) => e.key === "Enter" && run());

// Each enriched save gets its 384 numbers. They live under their own key,
// `embeddings`, by the same "source:id" as the save, because the popup and
// background read every save and don't need them. The save itself only gets
// `embedded: true`. Only enriched saves: one embedded from its title alone
// would never be redone once its description arrived. Re-importing a save
// replaces it without the flag, so it is embedded again from its new text
// the next time this page opens.
const EMBED_BATCH = 32;
await moveEmbeddingsOffSaves();
await embedSaves();

async function embedSaves() {
  const { saves = {} } = await chrome.storage.local.get("saves");
  const keys = Object.keys(saves).filter((k) => saves[k].enriched && !saves[k].embedded);
  const ready = status.textContent;

  for (let i = 0; i < keys.length; i += EMBED_BATCH) {
    status.textContent = `Embedding your saves: ${i} / ${keys.length}`;
    const batch = keys.slice(i, i + EMBED_BATCH);
    const output = await embed(batch.map((k) => passage(saves[k])), { pooling: "mean", normalize: true });
    const vectors = output.tolist();

    // Re-read saves just before writing, so a playlist stored meanwhile isn't lost.
    const { saves: latest = {}, embeddings = {} } = await chrome.storage.local.get(["saves", "embeddings"]);
    batch.forEach((key, j) => {
      if (!latest[key]) return;
      embeddings[key] = vectors[j];
      latest[key].embedded = true;
    });
    await chrome.storage.local.set({ saves: latest, embeddings });
  }
  status.textContent = keys.length ? `${ready} Embedded ${keys.length} saves.` : ready;
}

// One-time clean-up: the first version kept the numbers on each save.
// Move any found there to `embeddings`, so the saves are light again.
async function moveEmbeddingsOffSaves() {
  const { saves = {}, embeddings = {} } = await chrome.storage.local.get(["saves", "embeddings"]);
  const keys = Object.keys(saves).filter((k) => saves[k].embedding);
  if (!keys.length) return;
  for (const key of keys) {
    embeddings[key] = saves[key].embedding;
    saves[key].embedded = true;
    delete saves[key].embedding;
  }
  await chrome.storage.local.set({ saves, embeddings });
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
  const t = performance.now();
  // mean pooling: one vector per token, averaged into one for the whole text.
  // normalize: scale it to length 1, so comparing two texts is a plain dot product.
  const output = await embed(input, { pooling: "mean", normalize: true });
  const vector = output.data;
  const length = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0));

  out.hidden = false;
  out.textContent =
    `Input:      ${input}\n` +
    `Numbers:    ${vector.length}\n` +
    `First 8:    ${[...vector.slice(0, 8)].map((x) => x.toFixed(4)).join(", ")}\n` +
    `Length:     ${length.toFixed(4)}\n` +
    `Took:       ${(performance.now() - t).toFixed(0)} ms`;
}
