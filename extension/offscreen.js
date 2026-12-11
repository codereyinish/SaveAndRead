// The invisible page background.js opens once new saves are enriched.
// It embeds every enriched save that has no vector yet, then asks to be
// closed so the model's memory is freed. An offscreen page can only use
// chrome.runtime, so the saves come from background.js and the
// `embedded` flags go back to it.
import { loadModel, embedSaves, openVectors } from "./embed.js";

const ask = (message) => chrome.runtime.sendMessage(message);

try {
  const embed = await loadModel();
  const db = await openVectors();
  // One page embeds at a time; see the lock in search.js.
  await navigator.locks.request("embedding", async () => {
    const saves = await ask({ type: "embed-get-saves" });
    await embedSaves(embed, db, saves, (keys) => ask({ type: "embed-mark", keys }));
  });
} finally {
  ask({ type: "embed-done" });
}
