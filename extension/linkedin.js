// Runs inside your LinkedIn Saved posts page only. Nothing is read until you
// click "Import saved posts" in the bar it shows at the top. Then it reads
// the saves on the page, and the ones LinkedIn adds as you go further down
// (first through a "Show more results" button, later by loading more as you
// scroll), and hands them to background.js to store. It only reads the page:
// it never scrolls or clicks, so the import goes at your pace.

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Every post sits in a box carrying its id, e.g.
// data-chameleon-result-urn="urn:li:activity:7538694416564322305".
// LinkedIn's class names are regenerated each release, so posts are found
// by this attribute instead, whose value is the post's own id.
const POSTS = "[data-chameleon-result-urn]";

const seen = new Set(); // ids already read on this visit, so none is read twice
const strip = showStrip("SaveAndRead can import the posts saved on this page.");
let reading = false;

const importButton = document.createElement("button");
importButton.textContent = "Import saved posts";
importButton.style.cssText =
  "margin-left:12px;padding:5px 14px;border:0;border-radius:999px;" +
  "background:#2E5AAC;color:#fff;font:inherit;cursor:pointer;";
importButton.addEventListener("click", start, { once: true });
strip.append(importButton);

async function start() {
  strip.textContent = "SaveAndRead: looking for your saved posts…";
  await waitFor(POSTS);
  if (!document.querySelector(POSTS)) {
    strip.textContent = "SaveAndRead: found 0 posts — LinkedIn may have changed this page.";
    return;
  }
  await readNew();
  // LinkedIn adds boxes to the page as you click "Show more results" or scroll.
  new MutationObserver(readNew).observe(document.body, { childList: true, subtree: true });
}

// Reads the boxes not seen yet and sends them to background.js. The page
// changes many times while LinkedIn adds posts; one run at a time is enough,
// and a later change picks up anything that run missed.
async function readNew() {
  if (reading) return;
  reading = true;
  try {
    const boxes = [...document.querySelectorAll(POSTS)].filter((box) => !seen.has(postId(box)));
    if (boxes.length) {
      const posts = boxes.map(readBox);
      for (const post of posts) seen.add(post.id);
      chrome.runtime.sendMessage({ type: "store-posts", items: posts }, (reply) => {
        strip.textContent = `SaveAndRead: read ${seen.size} posts (${reply.total} saves in total). Scroll or click "Show more results" for more.`;
      });
    }
  } finally {
    reading = false; // even if one box can't be read, later batches still are
  }
}

// "urn:li:activity:7538694416564322305" → "7538694416564322305"
function postId(box) {
  return box.getAttribute("data-chameleon-result-urn").split(":").pop();
}

// A post's urn says "activity". A link you saved from elsewhere says
// "article"; its box holds a title and a website, not an author and text.
function readBox(box) {
  const urn = box.getAttribute("data-chameleon-result-urn");
  return urn.startsWith("urn:li:activity:") ? readPost(box) : readLink(box);
}

// The author's name is in a <span dir="ltr">. The post body is the longest
// <p> in the box (the other one holds the post's age, e.g. "21h •"). It
// already holds the whole post: "…see more" only un-hides the lines cut off
// on screen, so nothing is clicked. The button's own text is left out.
function readPost(box) {
  const id = postId(box);
  const body = [...box.querySelectorAll("p")].sort((a, b) => b.innerText.length - a.innerText.length)[0];
  let text = body?.innerText || ""; // innerText keeps the post's line breaks
  for (const button of body?.querySelectorAll("button") || []) text = text.replace(button.innerText, "");
  return {
    source: "linkedin",
    type: "post",
    id,
    author: box.querySelector('span[dir="ltr"]')?.innerText.trim() || "",
    text: text.trim(),
    published: postedOn(id),
    url: `https://www.linkedin.com/feed/update/urn:li:activity:${id}`,
  };
}

// A saved link: its title is in a <span dir="ltr">, its website on the
// box's last line ("gwthomas.github.io"). The page doesn't hold the link's
// own address; LinkedIn's address for it opens it. Its id isn't a time, so
// there is no published date.
function readLink(box) {
  const urn = box.getAttribute("data-chameleon-result-urn");
  const lines = [...box.querySelectorAll("p")].map((p) => p.innerText.trim()).filter(Boolean);
  return {
    source: "linkedin",
    type: "link",
    id: postId(box),
    title: box.querySelector('span[dir="ltr"]')?.innerText.trim() || "",
    site: lines.at(-1) || "",
    url: `https://www.linkedin.com/feed/update/${urn}`,
  };
}

// The day the post was published, as "2026-12-15", like a YouTube save's.
// A post id holds its creation time: drop its last 22 binary digits and
// what's left is milliseconds since 1970.
function postedOn(id) {
  return new Date(Number(BigInt(id) >> 22n)).toISOString().slice(0, 10);
}

// Waits until LinkedIn has drawn the first posts, up to 15 seconds.
async function waitFor(selector) {
  for (let i = 0; i < 30 && !document.querySelector(selector); i++) await wait(500);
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
