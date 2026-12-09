// The small panel that opens when you click the SaveAndRead icon.
// It closes as soon as a new tab opens, so it hands the work to background.js.

document.getElementById("youtube").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "start-youtube-import" });
});

document.getElementById("choose-playlists").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "start-choose-playlists" });
});

document.getElementById("stop").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "stop-import" });
  document.getElementById("status").textContent = "Import stopped. Everything imported so far is kept.";
});

// Asks youtube.js in the current tab to import the playlist it is showing.
// If the tab is not a playlist page, nothing answers and we say so.
document.getElementById("this-playlist").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const reply = await chrome.tabs.sendMessage(tab.id, { type: "import-this-playlist" });
    if (reply?.ok) return window.close();
  } catch {}
  document.getElementById("status").textContent =
    "Open a YouTube playlist first. If it is already open, reload the page and try again.";
});
