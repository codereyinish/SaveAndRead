// The extension's own script. It never sees page content directly;
// it receives messages from the popup and from youtube.js or linkedin.js running in a tab.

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
  // "↻ Refresh" in the popup: open your Playlists page to list them.
  if (message.type === "refresh-playlists") {
    chrome.tabs.create({ url: PLAYLISTS_URL }, (tab) => {
      setImport({ tabId: tab.id });
    });
  }

  // Then import the ones you ticked, one by one, in a single tab.
  if (message.type === "import-selected") importPlaylists(message.ids, true);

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

  // The list of playlists is stored for the popup; the Playlists tab closes.
  if (message.type === "playlists-found") {
    chrome.storage.local.set({ playlists: message.playlists }).then(async () => {
      await setImport({});
      setTimeout(() => chrome.tabs.remove(sender.tab.id).catch(() => {}), DONE_PAUSE_MS);
    });
  }

  // The popup saved a YouTube API key: fetch details for every save that lacks them.
  if (message.type === "enrich") enrich();

  // The invisible embedding page asks for the saves, reports which ones now
  // have a vector, and says when it's done so it can be closed.
  if (message.type === "embed-get-saves") {
    chrome.storage.local.get("saves").then(({ saves = {} }) => sendResponse(saves));
    return true;
  }
  if (message.type === "embed-mark") {
    markEmbedded(message.keys).then(() => sendResponse());
    return true;
  }
  if (message.type === "embed-done") chrome.offscreen.closeDocument().catch(() => {});

  if (message.type === "store-saves") {
    storeSaves(message.items).then((total) => {
      sendResponse({ total });
      setTimeout(() => finishPlaylist(sender.tab.id), DONE_PAUSE_MS);
    });
    return true; // keeps the reply channel open until storeSaves finishes
  }

  // Posts read from your LinkedIn Saved posts page. Unlike a playlist import,
  // the tab is yours and stays open: more posts come as you click
  // "Show more results".
  if (message.type === "store-posts") {
    storeSaves(message.items).then((total) => {
      sendResponse({ total });
      embedNew();
    });
    return true;
  }
});

// Imports the playlists with these ids, one by one, in a single tab.
function importPlaylists(ids, active) {
  const urls = ids.map((id) => `https://www.youtube.com/playlist?list=${id}`);
  chrome.tabs.create({ url: urls[0], active }, (tab) => {
    setImport({ tabId: tab.id, all: true, urls, done: 0 });
  });
}

// Once a day, import the playlists you ticked, in a tab in the background.
// Playlists imported before only read their new videos at the top, so this
// takes seconds. Skipped while another import is running, and unless you
// turned on "Check ticked playlists daily" in the popup: off by default, so
// nothing is read that you didn't ask for.
const CHECK_ALARM = "check-new-videos";
chrome.alarms.get(CHECK_ALARM).then((alarm) => {
  if (!alarm) chrome.alarms.create(CHECK_ALARM, { periodInMinutes: 24 * 60 });
});
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== CHECK_ALARM || (await getImport()).tabId) return;
  const { chosen = [], dailyCheck = false } = await chrome.storage.local.get(["chosen", "dailyCheck"]);
  if (dailyCheck && chosen.length) importPlaylists(chosen, false);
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
    enrich();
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
    enrich();
  }
}

// Saves live in chrome.storage.local, keyed by "source:id", so importing
// the same video twice updates it instead of adding a copy. A video found
// in several playlists keeps every playlist name. A video whose title is
// unchanged keeps what enrichment and embedding added, so re-importing a
// playlist only fetches and embeds the videos that are new or renamed.
// A LinkedIn post has no title or playlist: it keeps its embedding while
// its text is unchanged.
async function storeSaves(items) {
  const { saves = {} } = await chrome.storage.local.get("saves");
  for (const item of items) {
    const key = `${item.source}:${item.id}`;
    const playlists = new Set([...(saves[key]?.playlists || []), ...(item.playlists || [])]);
    const old = saves[key];
    const kept = old && old.title === item.title && old.text === item.text ? old : {};
    saves[key] = { ...kept, ...item, playlists: [...playlists] };
  }
  await chrome.storage.local.set({ saves });
  return Object.keys(saves).length;
}

// The playlist page has no descriptions, so they come from the YouTube Data API,
// with the key you saved in the popup, or else the extension's own: 50 videos per request, 1 unit each of
// the 10,000 free units a day. Each save gains description, tags, language,
// published and seconds, and is marked enriched so it is never asked for again.
// Deleted or private videos come back empty; they are marked enriched too.
const VIDEOS_API = "https://www.googleapis.com/youtube/v3/videos";
// The extension's own key, so details come without the user making one. It
// is readable in the extension's files, so it is restricted to the YouTube
// Data API in the console; all users share its 10,000 free units a day.
const EXTENSION_KEY = "AIzaSyA_J-xnHPAVbB-5oZPV409G8IjbQ-T6z_c";
const BATCH = 50;
let enriching = null; // one run at a time; a second call waits for the first

function enrich() {
  enriching ??= runEnrich().then(embedNew).finally(() => (enriching = null));
  return enriching;
}

async function runEnrich() {
  const { youtubeKey: userKey, saves = {} } = await chrome.storage.local.get(["youtubeKey", "saves"]);
  const youtubeKey = userKey || EXTENSION_KEY; // a key saved blank is "", which a default would keep
  const ids = Object.values(saves)
    .filter((s) => s.source === "youtube" && !s.enriched)
    .map((s) => s.id);

  for (let i = 0; i < ids.length; i += BATCH) {
    const batch = ids.slice(i, i + BATCH);
    const url = `${VIDEOS_API}?part=snippet,contentDetails&id=${batch.join(",")}&key=${youtubeKey}`;
    const response = await fetch(url);
    const body = await response.json();
    if (!response.ok) {
      // Bad key, API not enabled, or quota used up: say why and stop.
      await chrome.storage.local.set({ enrichError: body.error?.message || `HTTP ${response.status}` });
      return;
    }
    const found = new Map(body.items.map((v) => [v.id, v]));

    // Re-read saves just before writing, so a playlist stored meanwhile isn't lost.
    const { saves: latest = {} } = await chrome.storage.local.get("saves");
    for (const id of batch) {
      const save = latest[`youtube:${id}`];
      if (!save) continue;
      const video = found.get(id);
      if (video) {
        save.description = video.snippet.description || "";
        save.tags = video.snippet.tags || [];
        save.language = video.snippet.defaultAudioLanguage || video.snippet.defaultLanguage || "";
        save.published = video.snippet.publishedAt.slice(0, 10);
        save.seconds = toSeconds(video.contentDetails.duration);
        save.embedded = false; // embedded from its title alone until now: redo it with the description
      }
      save.enriched = true;
    }
    await chrome.storage.local.set({ saves: latest, enrichError: "" });
  }
}

// After an import, and enrichment if there is a key, embed new saves in an invisible page:
// the model can't run here, since Chrome stops this script after ~30
// seconds without events, and embedding many saves takes minutes.
// Only one such page can be open; if it already is, it carries on.
async function embedNew() {
  const { saves = {} } = await chrome.storage.local.get("saves");
  if (!Object.values(saves).some((s) => !s.embedded)) return;
  await chrome.offscreen
    .createDocument({ url: "offscreen.html", reasons: ["WORKERS"], justification: "Runs the embedding model on new saves" })
    .catch(() => {});
}

// Re-read saves just before writing, so a playlist stored meanwhile isn't lost.
async function markEmbedded(keys) {
  const { saves: latest = {} } = await chrome.storage.local.get("saves");
  for (const key of keys) if (latest[key]) latest[key].embedded = true;
  await chrome.storage.local.set({ saves: latest });
}

// "PT1H8M53S" → 4133
function toSeconds(duration) {
  const [, d = 0, h = 0, m = 0, s = 0] = duration.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) || [];
  return ((+d * 24 + +h) * 60 + +m) * 60 + +s;
}
