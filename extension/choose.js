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
  thumb.loading = "lazy"; // only load covers as you scroll to them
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

  // ▸ shows the playlist's videos in a scrollable panel under the row.
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "toggle";
  toggle.textContent = "▸";

  const peek = document.createElement("div");
  peek.className = "peek";
  peek.hidden = true;

  toggle.addEventListener("click", () => {
    peek.hidden = !peek.hidden;
    toggle.textContent = peek.hidden ? "▸" : "▾";
    if (!peek.hidden && !peek.dataset.loaded) fillPeek(peek, p.id);
  });

  row.append(box, thumb, name, count, open, toggle);
  list.append(row, peek);
}

async function fillPeek(peek, id) {
  peek.dataset.loaded = "yes";
  peek.textContent = "Loading…";
  try {
    const videos = await fetchPlaylistVideos(id);
    peek.textContent = videos.length ? "" : "No videos found. Use Open ↗ to see this playlist on YouTube.";
    for (const v of videos) {
      const item = document.createElement("a");
      item.className = "item";
      item.href = v.url;
      item.target = "_blank";

      const img = document.createElement("img");
      img.loading = "lazy";
      img.alt = "";
      if (v.thumb) img.src = v.thumb;

      const title = document.createElement("span");
      title.className = "title";
      title.textContent = v.title;

      const length = document.createElement("span");
      length.className = "length";
      length.textContent = v.length;

      item.append(img, title, length);
      peek.append(item);
    }
  } catch {
    delete peek.dataset.loaded; // let the next click try again
    peek.textContent = "Couldn't load this playlist. Use Open ↗ instead.";
  }
}

// Downloads the playlist page's HTML (without showing it) and reads the
// video list YouTube embeds in it. That holds the first ~100 videos —
// enough for a peek; the import itself still scrolls to get them all.
async function fetchPlaylistVideos(id) {
  const html = await (await fetch(`https://www.youtube.com/playlist?list=${id}`, { credentials: "include" })).text();
  const json = html.match(/var ytInitialData = (\{.*?\});<\/script>/s)?.[1];
  if (!json) throw new Error("no ytInitialData");

  const videos = [];
  (function walk(node) {
    if (!node || typeof node !== "object") return;
    const v = node.playlistVideoRenderer;
    if (v?.videoId) {
      videos.push({
        title: v.title?.runs?.[0]?.text || v.title?.simpleText || "",
        length: v.lengthText?.simpleText || "",
        thumb: v.thumbnail?.thumbnails?.at(-1)?.url || "",
        url: `https://www.youtube.com/watch?v=${v.videoId}`,
      });
      return;
    }
    const s = node.shortsLockupViewModel;
    const shortId = s?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId;
    if (shortId) {
      videos.push({
        title: s.overlayMetadata?.primaryText?.content || "",
        length: "Short",
        thumb: s.thumbnail?.sources?.[0]?.url || "",
        url: `https://www.youtube.com/shorts/${shortId}`,
      });
      return;
    }
    for (const key in node) walk(node[key]);
  })(JSON.parse(json));
  return videos;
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
  for (const row of list.querySelectorAll("label")) {
    row.hidden = !row.dataset.name.includes(text);
    if (row.hidden) {
      row.nextElementSibling.hidden = true; // fold its open peek away too
      row.querySelector(".toggle").textContent = "▸";
    }
  }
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
