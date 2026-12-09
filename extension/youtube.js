// Runs inside your Watch Later page only.
// Scrolls to the bottom so YouTube loads every video, reads each one
// from the page, and downloads the list as saves.json.

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

chrome.runtime.sendMessage({ type: "should-import" }, (reply) => {
  if (reply?.import) importWatchLater();
});

async function importWatchLater() {
  const strip = showStrip("SaveAndRead: collecting your Watch Later…");

  // YouTube adds more videos each time you reach the bottom.
  // Keep scrolling until the count stops growing three times in a row.
  let lastCount = -1;
  let sameRounds = 0;
  while (sameRounds < 3) {
    window.scrollTo(0, document.documentElement.scrollHeight);
    await wait(1500);
    const count = document.querySelectorAll("ytd-playlist-video-renderer").length;
    strip.textContent = `SaveAndRead: collected ${count} videos…`;
    sameRounds = count === lastCount ? sameRounds + 1 : 0;
    lastCount = count;
  }

  const videos = readVideos();
  download(videos, "saves.json");
  chrome.runtime.sendMessage({ type: "store-saves", items: videos }, (reply) => {
    strip.textContent = `SaveAndRead: done — ${videos.length} videos saved to saves.json and stored (${reply.total} saves in total)`;
  });
}

// Each video in the list is a <ytd-playlist-video-renderer> element.
function readVideos() {
  return [...document.querySelectorAll("ytd-playlist-video-renderer")]
    .map((el) => {
      const link = el.querySelector("a#video-title");
      const id = link ? new URL(link.href).searchParams.get("v") : null;
      return {
        source: "youtube",
        id,
        title: link?.title || link?.textContent.trim() || "",
        channel: el.querySelector("ytd-channel-name")?.innerText.trim().split("\n")[0] || "",
        length: el.querySelector("ytd-thumbnail-overlay-time-status-renderer")?.textContent.match(/\d+(?::\d{2})+/)?.[0] || "",
        url: `https://www.youtube.com/watch?v=${id}`,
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
