// The extension's own script. It never sees page content directly;
// it receives messages from content.js running in each tab.

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("[SaveAndRead] got", message, "from tab", sender.tab?.id);
  sendResponse({ ok: true, received: message.type });
});
