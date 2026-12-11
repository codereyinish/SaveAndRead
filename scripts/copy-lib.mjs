// Copies the model library into the extension. Chrome extensions can't load
// code from the internet, so the library and its WebAssembly engine ship
// inside extension/lib. The model's weights are data, not code: they
// download from Hugging Face on first use and the browser caches them.
import { copyFileSync, mkdirSync } from "node:fs";

const files = {
  "node_modules/@huggingface/transformers/dist/transformers.min.js": "transformers.min.js",
  "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs": "ort-wasm-simd-threaded.mjs",
  "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm": "ort-wasm-simd-threaded.wasm",
};

mkdirSync("extension/lib", { recursive: true });
for (const [from, to] of Object.entries(files)) copyFileSync(from, `extension/lib/${to}`);
console.log("Copied the model library into extension/lib");
