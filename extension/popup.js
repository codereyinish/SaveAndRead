// The small panel that opens when you click the SaveAndRead icon.
// It closes as soon as a new tab opens, so it hands the work to background.js.

const list = document.getElementById("list");
const filter = document.getElementById("filter");
const summary = document.getElementById("summary");
const status = document.getElementById("status");

document.getElementById("open-search").addEventListener("click", () => {
  chrome.tabs.create({ url: "search.html" });
});

document.getElementById("youtube").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "start-youtube-import" });
});

document.getElementById("stop").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "stop-import" });
  status.textContent = "Import stopped. Everything imported so far is kept.";
});

// Asks youtube.js in the current tab to import the playlist it is showing.
// If the tab is not a playlist page, nothing answers and we say so.
document.getElementById("this-playlist").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const reply = await chrome.tabs.sendMessage(tab.id, { type: "import-this-playlist" });
    if (reply?.ok) return window.close();
  } catch {}
  status.textContent = "Open a YouTube playlist first. If it is already open, reload the page and try again.";
});

// Re-reads your Playlists page. The popup closes while that tab opens;
// click the icon again once it says it found your playlists.
document.getElementById("refresh").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "refresh-playlists" });
});

// Your playlists, as last read from YouTube. Ticks are saved the moment
// you click, so nothing is lost when the popup closes.
const { playlists = [], chosen = [], saves = {} } = await chrome.storage.local.get(["playlists", "chosen", "saves"]);
const ticked = new Set(chosen);
// A playlist counts as imported once any save lists it. Saves keep playlist
// names, not ids, so rows are matched by name.
const imported = new Set(Object.values(saves).flatMap((s) => s.playlists || []));

if (!playlists.length) list.textContent = "Click ↻ Refresh to load your playlists.";

for (const p of playlists) {
  const row = document.createElement("label");
  row.dataset.name = p.name.toLowerCase();
  row.title = p.name;

  const box = document.createElement("input");
  box.type = "checkbox";
  box.value = p.id;
  box.checked = ticked.has(p.id);
  box.addEventListener("change", update);

  const thumb = document.createElement("img");
  thumb.className = "thumb";
  thumb.alt = "";
  thumb.loading = "lazy"; // only load covers as you scroll to them
  if (p.thumb) thumb.src = p.thumb;

  const name = document.createElement("span");
  name.className = "name";
  name.textContent = p.name;

  const count = document.createElement("span");
  count.className = "count";
  count.textContent = p.count === null ? "" : p.count.toLocaleString();

  row.append(box, thumb, name);
  if (imported.has(p.name)) {
    const mark = document.createElement("span");
    mark.className = "imported";
    mark.textContent = "imported";
    row.append(mark);
  }
  row.append(count);
  list.append(row);
}

const boxes = () => [...list.querySelectorAll("input")];
const visible = (box) => !box.closest("label").hidden;

function update() {
  const selected = boxes().filter((b) => b.checked);
  const videos = selected.reduce((sum, b) => sum + (playlists.find((p) => p.id === b.value).count || 0), 0);
  summary.textContent = `${selected.length} selected · ${videos.toLocaleString()} videos`;
  chrome.storage.local.set({ chosen: selected.map((b) => b.value) });
}

filter.addEventListener("input", () => {
  const text = filter.value.toLowerCase();
  for (const row of list.querySelectorAll("label")) row.hidden = !row.dataset.name.includes(text);
});

// Select all / none act on the rows the filter is showing.
document.getElementById("all").addEventListener("click", () => {
  boxes().filter(visible).forEach((b) => (b.checked = true));
  update();
});
document.getElementById("none").addEventListener("click", () => {
  boxes().filter(visible).forEach((b) => (b.checked = false));
  update();
});

// Imports the ticked playlists one by one in a new tab.
document.getElementById("import").addEventListener("click", () => {
  const ids = boxes().filter((b) => b.checked).map((b) => b.value);
  if (!ids.length) return (status.textContent = "Tick at least one playlist.");
  chrome.runtime.sendMessage({ type: "import-selected", ids });
});

if (playlists.length) update();

// Descriptions come from the YouTube Data API with your own key.
// Saving the key starts fetching details for every save that lacks them.
const keyInput = document.getElementById("key");
const details = document.getElementById("details");

document.getElementById("save-key").addEventListener("click", async () => {
  await chrome.storage.local.set({ youtubeKey: keyInput.value.trim() });
  keyInput.value = "";
  keyInput.placeholder = "Key saved";
  chrome.runtime.sendMessage({ type: "enrich" });
});

// "Details: 340 of 1,002 saves", updated live while enrich runs.
async function showDetails() {
  const { saves = {}, youtubeKey, enrichError } = await chrome.storage.local.get(["saves", "youtubeKey", "enrichError"]);
  const all = Object.values(saves);
  const done = all.filter((s) => s.enriched).length;
  if (youtubeKey) keyInput.placeholder = "Key saved";
  details.textContent = enrichError
    ? `Couldn't fetch details: ${enrichError}`
    : `Details: ${done.toLocaleString()} of ${all.length.toLocaleString()} saves`;
}
chrome.storage.onChanged.addListener(showDetails);
showDetails();
