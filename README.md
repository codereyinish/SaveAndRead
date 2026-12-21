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

**1. Import the saved items.** Content scripts read your own YouTube playlist
pages and your LinkedIn Saved posts page, only when you start an import: for a
video its title, channel and link; for a post its author, full text, date and
link. Everything is kept in the extension's storage in your browser.

**2. Tokenize.** The model doesn't read letters or words but *tokens*, pieces
of words from a vocabulary it learned, about 4 characters each in English:

```
"AI won't take your job" → ▁AI ▁won ' t ▁take ▁your ▁job
```

**3. Embed.** Each save is turned into an *embedding*: 384 numbers that stand
for what the text means, so texts about the same thing get similar numbers.
The model is [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small):
trained for search, about 100 languages, reads up to 512 tokens at a time, and
runs in Chrome at 8-bit precision (~118 MB) through
[Transformers.js](https://github.com/huggingface/transformers.js) and
WebAssembly, in a background thread so the page never freezes.

What gets embedded differs by source. A YouTube save is short: its title,
channel and the start of its description. A LinkedIn post can run to 3,000
characters, more than the model reads at once, so each post is cut at its
paragraph breaks into pieces of up to 1,000 characters, and each piece gets
its own embedding. Lines of only hashtags or links are left out. Why it is
done this way, and what was turned down, is in
[How LinkedIn posts are cut for search](docs/decisions.md#how-linkedin-posts-are-cut-for-search).

**4. Compare.** Your search is embedded the same way, then compared with every
save: the closer two embeddings point, the closer in meaning, scored from 0
to 1. A LinkedIn post scores as its best piece, so a match anywhere in it
counts. Comparing a few thousand saves takes milliseconds; no database or
server is needed.

**5. Get your saves.** Results are ranked best first, per source. For the posts
on screen, the sentences of the matching piece are scored too, and the one
that answers your search is highlighted when one clearly stands out. Each
result links back to the original post or video.

Every choice along the way, with the options turned down and why, is in
[docs/decisions.md](docs/decisions.md).

## Privacy

Your saves and searches never leave your browser. The only outside
connections are the one-time model download from Hugging Face, YouTube
thumbnails, and, if you add a key, the YouTube Data API for video details.
The full [privacy policy](docs/privacy.md) lists each one.
