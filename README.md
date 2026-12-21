# SaveAndRead

Search everything you saved on YouTube and LinkedIn, by meaning, without
anything leaving your computer.

## Why

Scrolling LinkedIn and YouTube, we save the posts and videos we think will be
useful later. They pile up in the same few lists, hundreds deep. When the
moment comes and you search for help, the answer you already found is often
sitting in your saves, and you never see it: the lists have no search, and
scrolling them by hand takes longer than starting over.

SaveAndRead imports what you saved on YouTube and LinkedIn and lets you search
it by what it means. Type *"how to prepare for an AI engineer interview"* and
it finds the interview-experience post you saved last month, even if it never
uses those words. A small search model runs inside Chrome itself: your saves
and your searches stay on your computer.

![Search results for LinkedIn saves, with the answering sentence highlighted](docs/images/search-linkedin.png)

## How to use

### Download

SaveAndRead isn't on the Chrome Web Store yet, so it is installed from this
repository. You need [Git](https://git-scm.com/) and
[Node.js](https://nodejs.org/) for the one-time setup.

```sh
git clone https://github.com/codereyinish/SaveAndRead.git
cd SaveAndRead
npm install          # copies the search model's engine into extension/lib
```

Then load it into Chrome:

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose the `extension` folder.
3. Pin SaveAndRead from the puzzle-piece menu so its icon stays in the toolbar.

### Run

**Import your YouTube saves.** Click the SaveAndRead icon, then **↻ Refresh**
to list your playlists. Tick the ones you want, Watch later and Liked videos
included, and click **Import selected**. Each playlist opens in a tab, is read,
and the tab closes. **Stop import** ends it early and keeps what was read.
Tick **Check ticked playlists daily** if you want new videos added on their
own once a day; it is off until you turn it on.

![The popup: search button, playlists, import and daily check](docs/images/popup.png)

**Import your LinkedIn saves.** Open your
[Saved posts](https://www.linkedin.com/my-items/saved-posts/) page and click
**Import saved posts** in the bar at the top. Then go down the page as far back
as you want, clicking LinkedIn's *Show more results* while it's there; every
post that appears is read. Nothing is read before you click.

![The Import saved posts bar on LinkedIn's Saved posts page](docs/images/linkedin-import.png)

**Search.** Click **Search your saves** in the popup. The first time, the
search model downloads (about 118 MB, once). New saves are prepared for search
with a progress bar, then a green **✓ All saves ready**. Type what you're
looking for; results come in two tabs, **LinkedIn** and **YouTube**, each
best first. A long post opens to its first lines with *see more*, and the
sentence that answers your search is highlighted.

![YouTube results for the same search](docs/images/search-youtube.png)

**Optional: video descriptions.** Paste your own free YouTube Data API key in
the popup's *Video details* box. Each video's description, date and length
are then fetched, which makes YouTube results noticeably better than titles
alone.

## How it works

A Manifest V3 extension with no server. Everything below runs in the browser.

**Import.** Content scripts read your own YouTube playlist pages
(`youtube.js`) and LinkedIn Saved posts page (`linkedin.js`), only on an
import you start, and hand items to the service worker (`background.js`),
which stores them in `chrome.storage.local` keyed `source:id`. YouTube saves
are optionally enriched with descriptions from the YouTube Data API, using
your own key.
Decided in [How do we get the saves?](docs/decisions.md#how-do-we-get-the-saves) and
[How the LinkedIn import reads posts](docs/decisions.md#how-the-linkedin-import-reads-posts).

**Tokenize and embed.** [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small)
(384-dim, 512-token context, ~100 languages, 8-bit ONNX, ~118 MB) runs through
[Transformers.js](https://github.com/huggingface/transformers.js) on
WebAssembly, single-threaded: in an offscreen document right after an import,
and in a Web Worker on the search page so the UI never blocks. Passages get
e5's `passage:` prefix, mean pooling, L2 normalization. Vectors live in
IndexedDB, keyed like the saves; a missing one is rebuilt from the save.
Why this model, IndexedDB, the offscreen document and the worker:
[How does search find saves by meaning?](docs/decisions.md#how-does-search-find-saves-by-meaning)

**What is embedded.** A YouTube save is short: title, channel and the first
300 characters of the description, one vector. A LinkedIn post can reach 3,000
characters (~680 tokens), past the model's context, so it is chunked at
paragraph breaks into pieces of up to 1,000 characters, hashtag- and link-only
lines dropped, one vector per piece. Why paragraph chunks, and why not
overlap, a whole-post vector or late chunking:
[How LinkedIn posts are cut for search](docs/decisions.md#how-linkedin-posts-are-cut-for-search).

**Compare.** The query is embedded with the `query:` prefix and scored against
every vector by dot product (cosine, since vectors are normalized); a post
scores as its best piece. A linear scan over a few thousand vectors takes
milliseconds, so there is no vector database (turned down in
[How does search find saves by meaning?](docs/decisions.md#how-does-search-find-saves-by-meaning)).

**Get your saves.** Results are ranked per source. For the LinkedIn posts on
screen, the sentences of the best piece are embedded at query time, and one is
highlighted only if it outscores its piece (see the end of
[How LinkedIn posts are cut for search](docs/decisions.md#how-linkedin-posts-are-cut-for-search)).

Every decision, with the alternatives turned down, is in
[docs/decisions.md](docs/decisions.md).

## Privacy

Your saves and searches never leave your browser. The only outside
connections are the one-time model download from Hugging Face, YouTube
thumbnails, and, if you add a key, the YouTube Data API for video details.
The full [privacy policy](docs/privacy.md) lists each one.
