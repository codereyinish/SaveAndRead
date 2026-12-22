// The small panel that opens when you click the SaveAndRead icon.
// It closes as soon as a new tab opens, so it hands the work to background.js.

const list = document.getElementById("list");
const filter = document.getElementById("filter");
const summary = document.getElementById("summary");
const status = document.getElementById("status");

// Opens the search page in its own tab; you type there, where the model
// stays loaded.
document.getElementById("search").addEventListener("click", () => {
  chrome.tabs.create({ url: "search.html" });
});

document.getElementById("stop").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "stop-import" });
  status.textContent = "Import stopped. Everything imported so far is kept.";
  status.className = "error";
});

// Re-reads your Playlists page and checks the imported playlists whose count
// changed, all in background tabs, so the popup stays open and shows progress.
const refresh = document.getElementById("refresh");
refresh.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "refresh-playlists" });
});

// Refresh's progress, shown in the button itself, from the import state
// background.js keeps in chrome.storage.session. When a Refresh ends, with
// or without new videos, it reads "✓ Refreshed" for 3 seconds.
const REFRESHED_MS = 3000;
let wasRefreshing = false;
function showRefresh(state = {}) {
  const icon = refresh.querySelector(".icon");
  const label = refresh.querySelector(".label");
  if (state.refresh) {
    refresh.className = "running";
    refresh.disabled = true;
    icon.textContent = "↻";
    label.textContent = state.urls
      ? `Finding new videos… ${state.done + 1} of ${state.urls.length}`
      : "Finding new videos…";
    wasRefreshing = true;
  } else if (wasRefreshing || state.refreshed) { // refreshed: reopened after a Refresh with nothing to check
    refresh.className = "done";
    icon.textContent = "✓";
    label.textContent = "Refreshed";
    wasRefreshing = false;
    setTimeout(() => {
      refresh.className = "";
      refresh.disabled = false;
      icon.textContent = "↻";
      label.textContent = "Refresh";
    }, REFRESHED_MS);
  }
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && changes.import) showRefresh(changes.import.newValue);
});
chrome.storage.session.get("import").then(({ import: state }) => showRefresh(state));

// Your playlists, as last read from YouTube. Ticks are saved the moment
// you click, so nothing is lost when the popup closes.
const { playlists = [], chosen = [], saves = {}, dailyCheck = false } = await chrome.storage.local.get(["playlists", "chosen", "saves", "dailyCheck"]);
const ticked = new Set(chosen);

// "Check ticked playlists daily": off until you turn it on. background.js
// reads it each day before importing anything.
const daily = document.getElementById("daily");
daily.checked = dailyCheck;
daily.addEventListener("change", () => chrome.storage.local.set({ dailyCheck: daily.checked }));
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
  if (!ids.length) {
    status.textContent = "Tick at least one playlist.";
    status.className = "error";
    return;
  }
  chrome.runtime.sendMessage({ type: "import-selected", ids });
});

if (playlists.length) update();

// Descriptions come from the YouTube Data API, with the extension's own key.
const details = document.getElementById("details");
const linkedinCount = document.getElementById("linkedin-count");

// "Details: 340 of 1,002 videos", updated live while enrich runs. Only
// YouTube saves get details fetched, so only they are counted there;
// LinkedIn saves get their own line, "LinkedIn: 48 posts, 6 links".
async function showDetails() {
  const { saves = {}, enrichError } = await chrome.storage.local.get(["saves", "enrichError"]);
  const all = Object.values(saves);
  const youtube = all.filter((s) => s.source === "youtube");
  const linkedin = all.filter((s) => s.source === "linkedin");
  const done = youtube.filter((s) => s.enriched).length;
  details.textContent = enrichError
    ? `Couldn't fetch details: ${enrichError}`
    : `Details: ${done.toLocaleString()} of ${youtube.length.toLocaleString()} videos${done === youtube.length && done ? " ✓" : ""}`;
  // Red if fetching failed, green once every video has its details.
  details.className = enrichError ? "error" : done === youtube.length && done ? "ok" : "";
  const posts = linkedin.filter((s) => s.type === "post").length;
  const links = linkedin.length - posts;
  linkedinCount.textContent = `LinkedIn: ${posts.toLocaleString()} posts, ${links.toLocaleString()} links`;
}
chrome.storage.onChanged.addListener(showDetails);
showDetails();
