// Runs inside every YouTube and LinkedIn page.
// It can read the page, but has no extension powers of its own,
// so it hands work to background.js by sending messages.

console.log("[SaveAndRead] content script running on", location.hostname);

chrome.runtime.sendMessage(
  { type: "hello", site: location.hostname },
  (reply) => console.log("[SaveAndRead] background replied:", reply)
);
