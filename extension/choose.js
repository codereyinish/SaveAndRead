// Lists every playlist found on your Playlists page. Tick the ones to
// import; the ticks are remembered for next time.

const list = document.getElementById("list");
const filter = document.getElementById("filter");
const summary = document.getElementById("summary");

const { playlists = [], chosen = [] } = await chrome.storage.local.get(["playlists", "chosen"]);
const ticked = new Set(chosen);

for (const p of playlists) {
  const row = document.createElement("label");
  row.dataset.name = p.name.toLowerCase();

  const box = document.createElement("input");
  box.type = "checkbox";
  box.value = p.id;
  box.checked = ticked.has(p.id);
  box.addEventListener("change", update);

  const thumb = document.createElement("img");
  thumb.className = "thumb";
  thumb.alt = "";
  if (p.thumb) thumb.src = p.thumb;

  const name = document.createElement("span");
  name.className = "name";
  name.textContent = p.name;

  const count = document.createElement("span");
  count.className = "count";
  count.textContent = p.count === null ? "" : `${p.count.toLocaleString()} ${p.count === 1 ? "video" : "videos"}`;

  // Opens the playlist on YouTube in a new tab, to see what's inside.
  const open = document.createElement("a");
  open.className = "open";
  open.href = `https://www.youtube.com/playlist?list=${p.id}`;
  open.target = "_blank";
  open.textContent = "Open ↗";

  row.append(box, thumb, name, count, open);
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
  for (const row of list.children) row.hidden = !row.dataset.name.includes(text);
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

document.getElementById("import").addEventListener("click", () => {
  const ids = boxes().filter((b) => b.checked).map((b) => b.value);
  if (!ids.length) return (summary.textContent = "Tick at least one playlist.");
  chrome.runtime.sendMessage({ type: "import-selected", ids });
  summary.textContent = `Importing ${ids.length} playlists in a new tab…`;
});

update();
