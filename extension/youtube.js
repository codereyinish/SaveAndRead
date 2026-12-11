// Runs inside YouTube playlist pages and your Playlists page only.
// Scrolls to the bottom so YouTube loads every video, reads each one
// from the page, and hands the list to background.js to store.

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Imports started from the popup's checklist or ↻ Refresh:
// background.js opened this tab and says whether to import.
chrome.runtime.sendMessage({ type: "should-import" }, (reply) => {
  if (!reply?.import) return;
  if (location.pathname === "/feed/playlists") findPlaylists();
  else importPlaylist(reply);
});

async function importPlaylist({ all, progress }) {
  const name = playlistName();
  const label = progress ? `playlist ${progress} · ${name}` : name;
  const strip = showStrip(`SaveAndRead: ${label} — collecting…`);

  // A playlist imported before only needs its new videos, which sit at the top.
  const { saves = {} } = await chrome.storage.local.get("saves");
  const known = new Set(Object.values(saves).filter((s) => s.playlists?.includes(name)).map((s) => s.id));
  let videos = known.size ? await newAtTop(known, name) : null;

  if (!videos) {
    // List rows for normal playlists; any /shorts/ link for Shorts-only
    // playlists, which YouTube shows as a grid of tiles instead of a list.
    await scrollToEnd(ITEMS, (count) => {
      strip.textContent = `SaveAndRead: ${label} — collected ${count} items…`;
    });
    videos = readAll(name);
  }
  // One file per single import. "All my playlists" skips it, or every
  // playlist would leave its own file in Downloads.
  if (!all) download(videos, "saves.json");
  chrome.runtime.sendMessage({ type: "store-saves", items: videos }, (reply) => {
    strip.textContent = `SaveAndRead: ${label} — done, ${videos.length} videos (${reply.total} saves in total). Closing…`;
  });
}

// For a playlist imported before. New videos are added at the top, so read
// the rows YouTube shows first, without scrolling, and stop once KNOWN_RUN
// videos in a row are already saved from this playlist: everything below is
// old. One known video isn't enough, since an old video liked again jumps to
// the top above new ones. Returns null when no such run turns up among the
// first rows, a big batch of new videos, so the caller scrolls through all.
// Videos removed from the playlist are not noticed.
const KNOWN_RUN = 5;

async function newAtTop(known, name) {
  await waitFor(ITEMS);
  const fresh = [];
  let run = 0;
  for (const item of readAll(name)) {
    if (!known.has(item.id)) {
      fresh.push(item);
      run = 0;
    } else if (++run === KNOWN_RUN) {
      return fresh;
    }
  }
  return null;
}

// Waits until YouTube has drawn the first items, up to 15 seconds.
async function waitFor(selector) {
  for (let i = 0; i < 30 && !document.querySelector(selector); i++) await wait(500);
}

// On youtube.com/feed/playlists: collect every playlist's id, name and
// video count, for the "Choose playlists" page. Nothing is imported here.
async function findPlaylists() {
  const strip = showStrip("SaveAndRead: finding your playlists…");
  const selector = 'a[href*="/playlist?list="]';
  await scrollToEnd(selector, () => {});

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

// The tile's cover. YouTube only loads a cover once its tile scrolls into
// view, so build it from the playlist's first video instead: the tile links
// to watch?v=ID, and every video's thumbnail lives at a fixed address.
function tileThumb(tile) {
  const first = tile?.querySelector('a[href*="/watch?v="]');
  const id = first && new URL(first.href).searchParams.get("v");
  if (id) return `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  const src = tile?.querySelector("img")?.src || "";
  return src.startsWith("http") ? src : "";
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

// Every item on the page, whichever layout YouTube drew it in.
function readAll(playlist) {
  return [...readVideos(playlist), ...readLockups(playlist), ...readShorts(playlist)];
}

// The newer layout, used for Liked videos: each video is a
// <yt-lockup-view-model> with the link in its thumbnail and title, the
// title in an <h3>, a link to the channel's /@handle page, and the length
// in a badge on the thumbnail.
function readLockups(playlist) {
  return [...document.querySelectorAll(LOCKUPS)]
    .map((el) => {
      const link = el.querySelector('a[href*="/watch?v="], a[href*="/shorts/"]');
      const href = link ? new URL(link.href) : null;
      const shortId = href?.pathname.match(/^\/shorts\/([\w-]+)/)?.[1];
      const id = href?.searchParams.get("v") || shortId || null;
      return {
        source: "youtube",
        type: shortId ? "short" : "video",
        id,
        title: el.querySelector("h3")?.innerText.trim() || "",
        channel: el.querySelector('a[href^="/@"], a[href^="/channel/"]')?.innerText.trim() || "",
        length: el.querySelector(".ytBadgeShapeText")?.textContent.match(/\d+(?::\d{2})+/)?.[0] || "",
        url: shortId ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
        playlists: [playlist],
      };
    })
    .filter((video) => video.id);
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

// Links to Shorts inside the page's main area (not the sidebar).
// One element per Short in a grid, so counting them counts Shorts.
const SHORT_TILES = "ytd-browse ytm-shorts-lockup-view-model, ytd-browse ytd-reel-item-renderer";
// Rows of the newer layout inside the page's main area (not the sidebar).
const LOCKUPS = "ytd-browse yt-lockup-view-model";
const ITEMS = `ytd-playlist-video-renderer, ${LOCKUPS}, ${SHORT_TILES}`;

// Shorts shown as grid tiles. Reads the /shorts/ID links inside each tile;
// the header's Play all button and cover also link to /shorts/ and are skipped.
// Shorts in list rows are already read by readVideos().
function readShorts(playlist) {
  const shorts = new Map();
  for (const a of document.querySelectorAll(`:is(${SHORT_TILES}) a[href*="/shorts/"]`)) {
    const id = new URL(a.href).pathname.match(/^\/shorts\/([\w-]+)/)?.[1];
    if (!id || shorts.has(id)) continue;
    shorts.set(id, {
      source: "youtube",
      type: "short",
      id,
      title: shortTitle(a),
      channel: "",
      length: "",
      url: `https://www.youtube.com/shorts/${id}`,
      playlists: [playlist],
    });
  }
  return [...shorts.values()];
}

// A Short's title: the link's title, else its label without the
// "1.2M views" part, else the first line of its tile that isn't a view count.
function shortTitle(a) {
  const titled = a.closest(SHORT_TILES)?.querySelector("a[title]");
  if (titled) return titled.title.trim();
  if (a.title) return a.title.trim();
  const label = a.getAttribute("aria-label")?.replace(/,?\s*[\d.,]+\s*[KMB]?\s+views.*$/i, "").trim();
  if (label) return label;
  const tile = a.closest(SHORT_TILES) || a;
  const lines = tile.innerText.split("\n").map((l) => l.trim());
  return lines.find((l) => l && !/views?$/i.test(l)) || "";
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
