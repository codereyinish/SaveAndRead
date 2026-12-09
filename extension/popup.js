// The small panel that opens when you click the SaveAndRead icon.
// It closes as soon as a new tab opens, so it hands the work to background.js.

document.getElementById("youtube").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "start-youtube-import" });
});
