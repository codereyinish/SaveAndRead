<p align="center">
  <img src="extension/icons/icon-128.png" width="80" alt="SaveAndRead icon">
</p>

<h1 align="center">SaveAndRead</h1>

<p align="center">
  Search everything you saved on YouTube and LinkedIn, by meaning.<br>
  Runs in your browser. Nothing leaves your computer.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Chrome-Manifest_V3-2E5AAC?logo=googlechrome&logoColor=white" alt="Chrome Manifest V3">
  <img src="https://img.shields.io/badge/runs-100%25_local-15803D" alt="Runs 100% local">
  <img src="https://img.shields.io/badge/model-multilingual--e5--small-FFD21E?logo=huggingface&logoColor=black" alt="Model: multilingual-e5-small">
  <img src="https://img.shields.io/github/v/tag/codereyinish/SaveAndRead?label=version&color=2E5AAC" alt="Latest version">
  <img src="https://img.shields.io/badge/license-MIT-lightgrey" alt="MIT license">
</p>

## Why

You scroll LinkedIn and YouTube, find something genuinely useful, and save it.
Maybe you read it, maybe you spend an evening researching until you find the
right few articles and videos. A month later you need that same knowledge, and
you start over: searching the internet, sitting through videos, sorting the
good ones from the rest. All the while, the answers you already picked out are
sitting in your saved lists, which have no search.

SaveAndRead makes everything you saved on YouTube and LinkedIn searchable by
meaning, so the research you already did is one search away. It all stays on
your computer.

## How it works

**1. Open the extension and import.** Tick the YouTube playlists you want,
Watch later and Liked videos included, and click **Import selected**. For
LinkedIn, open your [Saved posts](https://www.linkedin.com/my-items/saved-posts/)
page and click **Import saved posts**.

**2. Keep browsing.** The import runs in the background. New saves are
prepared for search on their own, and you can turn on a daily check so new
YouTube saves come in without you.

**3. Search.** Click **Search your saves** and type what you're looking for,
in your own words. Results come in two tabs, LinkedIn and YouTube, best match
first, and in a long post the sentence that answers you is highlighted.

<table>
  <tr>
    <td align="center" valign="top" width="30%"><img src="docs/images/popup.png" width="240" alt="The extension popup"><br><sub>1. Pick playlists and import</sub></td>
    <td align="center" valign="top" width="70%"><img src="docs/images/search-linkedin.png" width="520" alt="LinkedIn results with the answering sentence highlighted"><br><sub>3. LinkedIn results, answer highlighted</sub></td>
  </tr>
  <tr>
    <td></td>
    <td align="center" valign="top"><img src="docs/images/search-youtube.png" width="520" alt="YouTube results"><br><sub>3. The same search in your YouTube saves</sub></td>
  </tr>
</table>

## Install

SaveAndRead isn't on the Chrome Web Store yet, so it is installed from this
repository. You need [Git](https://git-scm.com/) and
[Node.js](https://nodejs.org/) for the one-time setup.

```sh
git clone https://github.com/codereyinish/SaveAndRead.git
cd SaveAndRead
npm install          # copies the search model's engine into extension/lib
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load
unpacked** and choose the `extension` folder. The first search downloads the
model once (~118 MB). For better YouTube results, add your own free YouTube
Data API key in the popup.

## Under the hood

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
