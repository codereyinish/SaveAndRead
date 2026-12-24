<h1 align="center"><img src="extension/icons/icon-128.png" width="36" align="top" alt=""> SaveAndRead</h1>

<p align="center">Search everything you saved already on the internet.</p>

<p align="center">
  <img src="https://img.shields.io/badge/Chrome-Manifest_V3-2E5AAC?logo=googlechrome&logoColor=white" alt="Chrome Manifest V3">
  <img src="https://img.shields.io/badge/semantic-search-2E5AAC" alt="Semantic search">
  <img src="https://img.shields.io/badge/runs-local-15803D" alt="Runs local">
  <img src="https://img.shields.io/badge/model-multilingual--e5--small-FFD21E?logo=huggingface&logoColor=black" alt="Model: multilingual-e5-small">
  <img src="https://img.shields.io/github/v/tag/codereyinish/SaveAndRead?label=version&color=2E5AAC" alt="Latest version">
  <img src="https://img.shields.io/badge/license-MIT-lightgrey" alt="MIT license">
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/mgpnlckhaekclpbkeecdjfpgoneepndd"><img src="https://img.shields.io/badge/Add_to_Chrome-2E5AAC?style=for-the-badge&logo=googlechrome&logoColor=white" height="40" alt="Add to Chrome"></a>
  &nbsp;
  <a href="https://manishbista.com/blog/saveandread/"><img src="https://img.shields.io/badge/Read_how_I_built_it-15803D?style=for-the-badge&logo=readme&logoColor=white" height="40" alt="Read how I built it"></a>
</p>

## 💡 Why

We doom-scroll LinkedIn and YouTube, find valuable posts and videos, and save
them, sometimes spending real time reading and researching until we find the
right ones. A month later we need that knowledge again and start over,
searching the internet and going through a bunch of videos and articles to
sort out the good ones, when the right ones were already saved during our last
research or doom-scroll.

SaveAndRead makes your saved items across YouTube and LinkedIn searchable by
meaning, with everything staying on your computer.

## ⚙️ How it works

1. 📺 **Import YouTube:** tick the playlists you want, or **Select all**, and
   click **Import selected**.
2. 💼 **Import LinkedIn:** open your
   [Saved posts](https://www.linkedin.com/my-items/saved-posts/), click
   **Import saved posts** and scroll through. LinkedIn blocks automated
   scrolling, so you do the scrolling.
3. 🔍 **Search your saves:** get results from across LinkedIn and YouTube.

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

## 📦 Install

**[Add SaveAndRead to Chrome](https://chromewebstore.google.com/detail/mgpnlckhaekclpbkeecdjfpgoneepndd)**
from the Chrome Web Store, then pin it from the puzzle icon in the toolbar.

The first search downloads the search model once (~118 MB).

<details>
<summary>Install from source</summary>

You need [Git](https://git-scm.com/) and [Node.js](https://nodejs.org/).

```sh
git clone https://github.com/codereyinish/SaveAndRead.git
cd SaveAndRead
npm install
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load
unpacked** and choose the `extension` folder.

</details>

## 🛠️ Under the hood

A Manifest V3 extension with no server. Everything below runs in the browser.

**Import.** Content scripts read your own YouTube playlist pages
(`youtube.js`) and LinkedIn Saved posts page (`linkedin.js`), only on an
import you start, and hand items to the service worker (`background.js`),
which stores them in `chrome.storage.local` keyed `source:id`. YouTube saves
are enriched with descriptions from the YouTube Data API, using the
extension's own key.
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

## 🧪 What's next

**A reranker.** I tested a second model (ms-marco-MiniLM, 23 MB) that sorts the
top 50 results again. Out of 75 searches, it found more of the good saves in
the top 10 for 27, fewer for 5, and the same for 43. It isn't in the extension
yet. [When should we use reranking?](https://manishbista.com/blog/when-to-use-reranking/)

**Search from Claude.** I'm connecting SaveAndRead to Claude through MCP, so you
can ask a question and get an answer with links from your own saves. Sign-in
works, and the search tool is being built.

## 🔒 Privacy

Your saves and searches never leave your browser. The only outside
connections are the one-time model download from Hugging Face, YouTube
thumbnails, and the YouTube Data API for video details.
The full [privacy policy](docs/privacy.md) lists each one.
