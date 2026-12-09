// The extension's own script. It never sees page content directly;
// it receives messages from the popup and from youtube.js running in a tab.

const WATCH_LATER_URL = "https://www.youtube.com/playlist?list=WL";

// The tab we opened for an import. Visiting Watch Later on your own
// does not start an import; only a tab opened from the popup does.
let importTabId = null;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "start-youtube-import") {
    chrome.tabs.create({ url: WATCH_LATER_URL }, (tab) => {
      importTabId = tab.id;
    });
  }

  if (message.type === "should-import") {
    const isImportTab = sender.tab?.id === importTabId;
    if (isImportTab) importTabId = null;
    sendResponse({ import: isImportTab });
  }
});
