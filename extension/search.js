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
