// The search page's second thread. It runs the model, so the page itself
// never waits on it: typing, scrolling, drawing results and the progress bar
// carry on while texts are embedded. The page sends { id, input } and gets
// back { id, data, dims }, the same numbers the model gives directly.
// It is one more thread, not one more model: the page no longer loads it.
import { loadModel } from "./embed.js";

const model = loadModel((progress) => postMessage({ progress }));
// Ready, or why not: a failure here would otherwise leave the page waiting.
model.then(
  () => postMessage({ ready: true }),
  (error) => postMessage({ failed: error?.message || String(error) }),
);

onmessage = async ({ data: { id, input } }) => {
  try {
    const output = await (await model)(input, { pooling: "mean", normalize: true });
    postMessage({ id, data: output.data, dims: output.dims });
  } catch (error) {
    postMessage({ id, error: error.message });
  }
};
