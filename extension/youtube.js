// Runs inside YouTube playlist pages and your Playlists page only.
// Scrolls to the bottom so YouTube loads every video, reads each one
// from the page, and hands the list to background.js to store.

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Imports started from the popup's "Watch Later" and "All my playlists"
// buttons: background.js opened this tab and says whether to import.
chrome.runtime.sendMessage({ type: "should-import" }, (reply) => {
  if (!reply?.import) return;
  if (location.pathname === "/feed/playlists") findPlaylists();
  else importPlaylist(reply);
});

// Imports started from the popup's "This playlist" button.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "import-this-playlist") {
    const onPlaylist = location.pathname === "/playlist";
    sendResponse({ ok: onPlaylist });
    if (onPlaylist) importPlaylist({});
  }
});

async function importPlaylist({ all, progress }) {
  const name = playlistName();
  const label = progress ? `playlist ${progress} · ${name}` : name;
  const strip = showStrip(`SaveAndRead: ${label} — collecting…`);

  await scrollToEnd("ytd-playlist-video-renderer", (count) => {
    strip.textContent = `SaveAndRead: ${label} — collected ${count} videos…`;
  });

  const videos = readVideos(name);
  // One file per single import. "All my playlists" skips it, or every
  // playlist would leave its own file in Downloads.
  if (!all) download(videos, "saves.json");
  chrome.runtime.sendMessage({ type: "store-saves", items: videos }, (reply) => {
    strip.textContent = `SaveAndRead: ${label} — done, ${videos.length} videos (${reply.total} saves in total). Closing…`;
  });
}

// On youtube.com/feed/playlists: collect every playlist's id, name and
// video count, for the "Choose playlists" page. Nothing is imported here.
async function findPlaylists() {
  const strip = showStrip("SaveAndRead: finding your playlists…");
  const selector = 'a[href*="/playlist?list="]';
  await scrollToEnd(selector, () => {});
  strip.textContent = "SaveAndRead: loading playlist covers…";
  await sweepDown();

  const found = new Map();
  for (const a of document.querySelectorAll(selector)) {
    if (a.closest("ytd-guide-renderer, ytd-mini-guide-renderer")) continue; // skip the sidebar
    const id = new URL(a.href).searchParams.get("list");
    if (found.has(id)) continue;
    const tile = a.closest("yt-lockup-view-model, ytd-rich-item-renderer, ytd-grid-playlist-renderer");
    found.set(id, { id, name: tileName(tile, a), count: tileCount(tile), thumb: tileThumb(tile) });
  }
  const playlists = [...found.values()];
  strip.textContent = `SaveAndRead: found ${playlists.length} playlists — click the SaveAndRead icon to choose. Closing…`;
  chrome.runtime.sendMessage({ type: "playlists-found", playlists });
}

// The playlist's title: the tile's heading, else its first line of text
// that isn't a count, a label or a button.
function tileName(tile, link) {
  const heading = tile?.querySelector("h3")?.innerText.trim();
  if (heading) return heading;
  const skip = /^(\d[\d,]*\s+videos?|private|public|unlisted|playlist|view full playlist|updated .*|\d+:\d+)$/i;
  const lines = (tile?.innerText || link.innerText).split("\n").map((l) => l.trim());
  return lines.find((l) => l && !skip.test(l)) || "Untitled playlist";
}

// The tile's cover image, loaded during sweepDown(). If it still isn't
// there, build it from the playlist's first video: every video's thumbnail
// lives at a fixed address.
function tileThumb(tile) {
  const src = tile?.querySelector("img")?.src || "";
  if (src.startsWith("http")) return src;
  const first = tile?.querySelector('a[href*="/watch?v="]');
  const id = first && new URL(first.href).searchParams.get("v");
  return id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : "";
}

// YouTube only loads a tile's cover once the tile is on screen, and
// scrollToEnd() jumps past most of them. So go back to the top and move
// down one screen at a time, letting every tile come into view.
async function sweepDown() {
  window.scrollTo(0, 0);
  await wait(500);
  const atBottom = () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 10;
  while (!atBottom()) {
    window.scrollBy(0, window.innerHeight * 0.9);
    await wait(400);
  }
  await wait(500);
}

// "1,021 videos" → 1021; null when the tile shows no count.
function tileCount(tile) {
  const match = tile?.innerText.match(/([\d,]+)\s+videos?/i);
  return match ? Number(match[1].replace(/,/g, "")) : null;
}

// YouTube adds more items each time you reach the bottom.
// Keep scrolling until the count stops growing three times in a row.
async function scrollToEnd(selector, onCount) {
  let lastCount = -1;
  let sameRounds = 0;
  while (sameRounds < 3) {
    window.scrollTo(0, document.documentElement.scrollHeight);
    await wait(1500);
    const count = document.querySelectorAll(selector).length;
    onCount(count);
    sameRounds = count === lastCount ? sameRounds + 1 : 0;
    lastCount = count;
  }
}

// The tab title reads "(12) Watch later - YouTube"; keep just "Watch later".
function playlistName() {
  return document.title.replace(/^\(\d+\)\s*/, "").replace(/ - YouTube$/, "").trim() || "Untitled playlist";
}

// Each video in the list is a <ytd-playlist-video-renderer> element.
function readVideos(playlist) {
  return [...document.querySelectorAll("ytd-playlist-video-renderer")]
    .map((el) => {
      const link = el.querySelector("a#video-title");
      // Videos link to watch?v=ID; Shorts link to /shorts/ID.
      const href = link ? new URL(link.href) : null;
      const shortId = href?.pathname.match(/^\/shorts\/([\w-]+)/)?.[1];
      const id = href?.searchParams.get("v") || shortId || null;
      return {
        source: "youtube",
        type: shortId ? "short" : "video",
        id,
        title: link?.title || link?.textContent.trim() || "",
        channel: el.querySelector("ytd-channel-name")?.innerText.trim().split("\n")[0] || "",
        length: el.querySelector("ytd-thumbnail-overlay-time-status-renderer")?.textContent.match(/\d+(?::\d{2})+/)?.[0] || "",
        url: shortId ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
        playlists: [playlist],
      };
    })
    .filter((video) => video.id);
}

function download(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

function showStrip(text) {
  const strip = document.createElement("div");
  strip.textContent = text;
  strip.style.cssText =
    "position:fixed;top:0;left:0;right:0;z-index:99999;padding:10px 16px;" +
    "background:#111;color:#fff;font:14px system-ui,sans-serif;text-align:center;";
  document.body.append(strip);
  return strip;
}
