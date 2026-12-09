// The extension's own script. It never sees page content directly;
// it receives messages from the popup and from youtube.js running in a tab.

const WATCH_LATER_URL = "https://www.youtube.com/playlist?list=WL";
const PLAYLISTS_URL = "https://www.youtube.com/feed/playlists";

// How long the "done" strip stays visible before the tab closes or moves on.
const DONE_PAUSE_MS = 2000;

// The tab we opened for an import. Visiting a playlist on your own
// does not start an import; only a tab opened from the popup does.
// Kept in chrome.storage.session rather than a variable: Chrome stops this
// script after ~30 seconds without events, and a long import outlasts that.
const getImport = async () => (await chrome.storage.session.get("import")).import || {};
const setImport = (state) => chrome.storage.session.set({ import: state });

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "start-youtube-import") {
    chrome.tabs.create({ url: WATCH_LATER_URL }, (tab) => {
      setImport({ tabId: tab.id });
    });
  }

  // "Choose playlists": first open your Playlists page to list them.
  if (message.type === "start-choose-playlists") {
    chrome.tabs.create({ url: PLAYLISTS_URL }, (tab) => {
      setImport({ tabId: tab.id });
    });
  }

  // Then import the ones you ticked, one by one, in a single tab.
  if (message.type === "import-selected") {
    const urls = message.ids.map((id) => `https://www.youtube.com/playlist?list=${id}`);
    chrome.tabs.create({ url: urls[0] }, (tab) => {
      setImport({ tabId: tab.id, all: true, urls, done: 0 });
    });
  }

  if (message.type === "stop-import") {
    getImport().then((state) => {
      setImport({});
      if (state.tabId) chrome.tabs.remove(state.tabId).catch(() => {});
    });
  }

  if (message.type === "should-import") {
    getImport().then((state) => {
      const isImportTab = sender.tab?.id === state.tabId;
      const progress = state.all && state.urls.length ? `${state.done + 1} of ${state.urls.length}` : undefined;
      sendResponse({ import: isImportTab, all: state.all, progress });
    });
    return true; // keeps the reply channel open until getImport finishes
  }

  // The list of playlists goes to the chooser page; the Playlists tab closes.
  if (message.type === "playlists-found") {
    chrome.storage.local.set({ playlists: message.playlists }).then(async () => {
      await setImport({});
      chrome.tabs.remove(sender.tab.id).catch(() => {});
      chrome.tabs.create({ url: chrome.runtime.getURL("choose.html") });
    });
  }

  if (message.type === "store-saves") {
    storeSaves(message.items).then((total) => {
      sendResponse({ total });
      setTimeout(() => finishPlaylist(sender.tab.id), DONE_PAUSE_MS);
    });
    return true; // keeps the reply channel open until storeSaves finishes
  }
});

// Closing the import tab by hand also stops the import.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  if ((await getImport()).tabId === tabId) setImport({});
});

// After a playlist is stored: in "All my playlists", go to the next one;
// otherwise close the tab.
async function finishPlaylist(tabId) {
  const state = await getImport();
  if (state.all && state.tabId === tabId) {
    state.done += 1;
    openNext(state);
  } else {
    if (state.tabId === tabId) await setImport({});
    chrome.tabs.remove(tabId).catch(() => {}); // already closed if the import was stopped
  }
}

// Loads the next playlist into the import tab, or closes it after the last one.
async function openNext(state) {
  const url = state.urls[state.done];
  if (url) {
    await setImport(state);
    chrome.tabs.update(state.tabId, { url });
  } else {
    await setImport({});
    chrome.tabs.remove(state.tabId);
  }
}

// Saves live in chrome.storage.local, keyed by "source:id", so importing
// the same video twice updates it instead of adding a copy. A video found
// in several playlists keeps every playlist name.
async function storeSaves(items) {
  const { saves = {} } = await chrome.storage.local.get("saves");
  for (const item of items) {
    const key = `${item.source}:${item.id}`;
    const playlists = new Set([...(saves[key]?.playlists || []), ...item.playlists]);
    saves[key] = { ...item, playlists: [...playlists] };
  }
  await chrome.storage.local.set({ saves });
  return Object.keys(saves).length;
}
