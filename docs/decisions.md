# Decisions

✅ chosen · ❌ turned down · ⏸ later, if needed — with the one-line reason.

## How do we get the saves?

```
├── Official APIs
│   └── ❌ YouTube's API can't read Watch Later; LinkedIn has none for saved posts
├── Screen recording
│   └── ❌ loses links, error-prone
├── Scrape public LinkedIn pages
│   └── ❌ login walls, blocking, against LinkedIn's terms
└── ✅ Chrome extension reads the pages you're logged in to
    ├── YouTube Watch Later
    │   ├── ❌ read ytInitialData — holds only the first 100 videos
    │   ├── ✅ scroll to the end, then read the page HTML — has all of them
    │   └── ✅ read both row layouts — Liked videos is drawn with YouTube's
    │          newer <yt-lockup-view-model> rows, Watch later with the classic
    │          <ytd-playlist-video-renderer>; reading only one imported 0 likes
    ├── YouTube playlists (named playlists are often the best-curated saves)
    │   ├── ❌ open each video — one page load per video, looks like a bot
    │   ├── ✅ one playlist page at a time, same scroll-and-read
    │   ├── Importing a playlist again
    │   │   ├── ❌ scroll through all of it again — a minute for 1,300 videos to
    │   │   │      find the few new ones
    │   │   ├── ❌ compare video counts — a like and an un-like on the same day
    │   │   │      leave the count unchanged, and YouTube counts videos that
    │   │   │      no longer show, so counts never match the saves
    │   │   ├── ✅ read only the top, where new videos are added (Liked videos
    │   │   │      and Watch later both), and stop after 5 videos in a row
    │   │   │      already saved from it; each check is an id lookup in saves
    │   │   │   ├── ❌ stop at the first saved one — an old video liked again
    │   │   │   │      jumps to the top, above new ones
    │   │   │   └── ✅ no such run in the first rows, a big batch of new videos —
    │   │   │          scroll through everything instead
    │   │   ├── ⏸ notice videos removed from a playlist — needs a full scroll
    │   │   ├── ✅ once a day, the ticked playlists in a background tab —
    │   │   │      new videos arrive without opening anything
    │   │   ├── ❌ ↻ Refresh checks every playlist imported before — one page
    │   │   │      load each, even for playlists with nothing new
    │   │   └── ✅ ↻ Refresh checks the imported playlists whose count changed,
    │   │          the same way — you can't tell which playlist has new videos;
    │   │          a video added and one removed leave the count unchanged,
    │   │          and Import selected catches those
    │   ├── ❌ import all playlists blindly — 223 playlists, mostly gym and recipes
    │   ├── ❌ "Watch Later" and "This playlist" buttons — the checklist already
    │   │      lists Watch later and every playlist of yours, so they repeated it
    │   ├── ✅ a playlist checklist (ticks remembered)
    │   │   ├── ❌ checklist on its own page — one more place to go
    │   │   └── ✅ checklist inside the popup, scrollable, with covers
    │   ├── ✅ covers built from each playlist's first video — YouTube only loads
    │   │      tile images as they scroll into view, so many came back blank
    │   ├── ❌ expand a playlist to peek at its videos — cramped in a popup, and
    │   │      needs youtube.com access; cover + name is enough to recognise one
    │   ├── ✅ Stop button; closing the import tab also stops it
    │   ├── ✅ a video in several playlists = one save listing every playlist name
    │   ├── ✅ Shorts recorded too, tagged type: "short"
    │   │   └── ✅ read only from their grid tiles — the header's Play all
    │   │          button also links to the first Short
    │   └── ✅ multi-playlist imports skip per-playlist downloads — would flood Downloads
    └── LinkedIn saved posts
        ├── ❌ extension scrolls by itself — automation can get accounts restricted
        └── ✅ you scroll, extension only reads — looks like normal browsing
```

## How much access does the extension get?

```
├── ✅ content scripts only on YouTube playlist pages and your Playlists page;
│      saves files like a download link, so no "downloads" permission
└── ✅ "storage" — keeps saves (and later, vectors) inside the extension
```

## Where does the data live?

```
├── ❌ localStorage — belongs to the website the script runs on, and the
│      background worker can't reach it
├── ❌ chrome.storage.sync — follows your Google account, but holds 100 KB
├── ❌ our own server — saves leave your machine, someone pays for hosting
├── ✅ chrome.storage.local → saves — on disk in the Chrome profile, survives
│      quitting Chrome, 10 MB (~1.5 MB with descriptions)
├── ✅ chrome.storage.session → the import in progress — wiped on quit, so an
│      import never restarts by itself
├── ✅ IndexedDB → vectors — stores number arrays as-is; rebuilt from saves
│      if lost, so saves stay the single source of truth
└── ⏸ sync across devices through Google Drive's hidden app folder —
       only once a second device is in use
```

## How are saves held so one can be found by its id?

```
├── ❌ an array of saves — finding one means checking each in turn: O(n)
├── ✅ an object keyed by "source:id" — a hash map: O(1) on average
│   ├── a hash function turns the key's text into a number, always the
│   │      same number for the same text
│   ├── that number modulo the slot count picks a slot in an internal
│   │      array; storing and looking up both go straight to that slot,
│   │      so the time doesn't grow with the number of saves
│   ├── collision — two keys land in one slot; the slot keeps both and
│   │      compares the actual keys, rarely more than one or two
│   └── growing — past ~75% full, everything moves into an array twice the
│          size: one O(n) step, rare, so each insert is O(1) amortized
└── used by: importing a video twice updates it instead of copying it, and
       the planned check for new videos asks "is this id saved?" per video
```

## What does the user get?

```
└── ✅ a search box — type anything, get your saves closest in meaning
```

## How does search find saves by meaning?

```
└── ✅ embedding model
    ├── What text represents a save?
    │   ├── ✅ title + channel — one save = one chunk, no splitting
    │   └── ✅ + start of the description — titles alone are thin
    │       ├── ✅ fetched from the YouTube Data API after each import,
    │       │      50 videos a call, user's own free key (~21 calls for 1,002)
    │       │   ├── ✅ API key — video details are public, so no sign-in
    │       │   ├── ❌ OAuth — only needed for a user's private data
    │       │   ├── ❌ service account — for servers; there is none
    │       │   ├── ✅ key typed into the popup, kept in chrome.storage.local,
    │       │   │      restricted to the YouTube Data API in the console
    │       │   ├── ✅ for now: one shared key inside the extension, used
    │       │   │      when the user has none — almost no user sets up a key,
    │       │   │      and without descriptions search is weak; anyone can read
    │       │   │      the key and use up its quota, so it is restricted to the
    │       │   │      YouTube Data API; a user's own key still comes first
    │       │   ├── ⏸ once there are enough users: a small relay server (e.g. a
    │       │   │      Cloudflare Worker) holds the key, so it isn't in the
    │       │   │      extension; 10,000 free units a day cover ~500,000 videos;
    │       │   │      video ids pass through it, saves and searches stay local
    │       │   ├── ✅ runs when the key is saved and after every import,
    │       │   │      only for saves not yet enriched
    │       │   ├── ✅ deleted or private videos marked enriched too —
    │       │   │      otherwise they'd be asked for on every run
    │       │   ├── ❌ re-importing a save drops its details — every video
    │       │   │      in the playlist is fetched and embedded again, minutes
    │       │   │      of work for a handful of new videos
    │       │   ├── ✅ re-importing keeps a save's details and embedding when
    │       │   │      its title is unchanged — only new or renamed videos are
    │       │   │      fetched and embedded; a description edited under the
    │       │   │      same title keeps its old text
    │       │   └── ⏸ take the title from the API too — would repair a
    │       │          title the page reader gets wrong without a re-import
    │       ├── ❌ open each video page — slow, looks like a bot
    │       ├── ✅ only the first ~300 characters embedded — the rest is
    │       │      mostly links and sponsors, which blur the meaning
    │       └── evaluation compares title only / +300 chars / full description
    ├── Requests like "Hindi, under 20 min"
    │   ├── ❌ leave it to the embedding — it is bad at yes/no facts
    │   ├── ✅ hybrid: the request becomes topic + filters; filters drop
    │   │      saves, the embedding ranks the rest
    │   ├── ✅ language, upload date, length in seconds from the same API call
    │   ├── ⏸ guess language from the title's script when the API leaves it blank
    │   └── ⏸ presenter gender, transcripts — not in any metadata
    ├── ❌ bge-small-en — English only (29 of 982 titles are Hindi/Nepali)
    ├── ❌ all-MiniLM — weaker at search
    ├── ⏸ EmbeddingGemma — more accurate but ~2× the size; backup if e5 misses
    ├── ✅ multilingual-e5-small — trained for search, ~100 languages,
    │      ~120 MB, runs in Chrome: free, private, offline
    └── Where the embeddings live and how matches are found
        ├── ❌ on each save — the popup and background read every save,
        │      and the numbers made each one ~5× heavier
        ├── ❌ under their own key in chrome.storage.local — stored as
        │      text, ~7.7 KB a save, so 1,230 saves passed its 10 MB cap
        ├── ✅ in IndexedDB, as the storage choice above says, by the save's
        │      "source:id" — ~1.5 KB a save; the save gets only
        │      `embedded: true`, which re-importing drops, and a missing
        │      vector is rebuilt, so the numbers always follow the saves
        ├── ❌ only enriched saves are embedded — without a YouTube API
        │      key no video is enriched, so search found none of them
        ├── ✅ every save is embedded, a video without a description from
        │      its title and channel — enrichment drops `embedded`, so it
        │      is redone once the description arrives
        ├── When saves get embedded
        │   ├── ❌ only when the search page opens — new saves wait, and
        │   │      the first search after a big import waits minutes
        │   ├── ❌ in background.js — Chrome stops it after ~30 s idle,
        │   │      and a large run takes minutes
        │   └── ✅ right after an import, in an invisible offscreen page
        │          that closes when done; it has no chrome.storage, so it
        │          gets the saves from background.js by message. The
        │          search page still embeds anything missed, after
        │          waiting on a shared lock (navigator.locks), so the two
        │          pages never embed the same saves at once
        ├── ✅ the query is compared with every save by dot product —
        │      ~1,000 saves take a few milliseconds
        ├── ❌ vector database — its index only pays off at hundreds of
        │      thousands of items, and it needs a server: no longer free,
        │      private or offline
        └── ✅ run the search page's model in a Web Worker — a large
               embedding run froze the page ("Page unresponsive"), since
               the model and the page shared one thread; same model, loaded
               once, same speed, the page just never waits on it
```

## How the LinkedIn import reads posts

Chrome runs `linkedin.js` on the Saved posts page only (`manifest.json`):
```json
"matches": ["https://www.linkedin.com/my-items/saved-posts/*"]
```

**Find posts by their id, not their class.** Class names are hashes the
build regenerates every release. The id attribute's value is the post's
database id, the same every visit.
```js
const POSTS = "[data-chameleon-result-urn]";   // "urn:li:activity:7538…"
```

**Read each post once.** `seen` holds the ids already read on this visit;
the storage key `linkedin:<id>` stops duplicates across visits.
```js
const boxes = [...document.querySelectorAll(POSTS)].filter((box) => !seen.has(postId(box)));
```

**Catch new posts.** The page shows 10, then a "Show more results" button
you click; after ~250 saves it loads more as you scroll instead. Either way
boxes get added, and the observer reads them.
```js
new MutationObserver(readNew).observe(document.body, { childList: true, subtree: true });
```

**One post becomes one save.** The text is the longest `<p>`; the other
holds the post's age. The `<p>` already holds the whole post: "…see more"
only un-hides lines cut off on screen (10 posts read before and after a
click matched), so nothing is clicked.
```js
{ source: "linkedin", id, author, text,
  url: `https://www.linkedin.com/feed/update/urn:li:activity:${id}` }
```

**Two kinds of save.** The urn says which: `urn:li:activity:` is a post;
`urn:li:article:` is a link saved from elsewhere (a PDF, a course page),
whose box holds a title and a website instead of an author and text. Both
are keyed by the number after the last `:`, and get `type: "post"` or
`type: "link"`, like YouTube's `"video"` / `"short"`.

**Date from the id.** A post id holds its creation time: drop its last 22
binary digits and the rest is milliseconds since 1970 (Snowflake-style ids).
```js
new Date(Number(BigInt(id) >> 22n))   // 7538694416564322305 → 2026-12-15
```
A link's id isn't a time (some decode to 2033), so links have no date.

**One bad box can't stop the import.** `reading` is reset in `finally`:
the first version threw on a link's id, stayed "busy", and silently
skipped every batch after it.

**Say when the page changes.** No post boxes after 15 s → the strip reads
"found 0 posts — LinkedIn may have changed this page", not a silent empty
import.

## How LinkedIn posts are cut for search

A YouTube save is a title and the start of a description, a few dozen words.
A LinkedIn post can be up to 3,000 characters, about 680 tokens, and e5 reads
at most 512 at a time; the library silently drops the rest. Embedding only
the first 1,000 characters kept every post inside that limit but made
anything after them unsearchable, often the list or tips the post's opening
promised.

**Cut each post into pieces at its paragraph breaks.** Paragraphs are grouped
into a piece until the next one would pass 1,000 characters (~230 tokens);
a paragraph longer than that is cut at its last sentence end. A recent
benchmark of 36 chunking methods ranked paragraph grouping best, and plain
fixed-size cuts among the worst.
```js
const PIECE = 1000;   // characters, well inside e5's 512 tokens
```

**A post scores as its best piece.** Each piece gets its own vector, kept as a
list under the post's key; the query is compared with each, and the highest
score is the post's. Taking the best passage, rather than the first or the
sum, is the long-standing standard for ranking long documents (Dai & Callan,
2019). Averaging was turned down: it blurs the post's points together again.
```js
{ version: PIECES_VERSION, pieces: [vector, vector, …] }
```

**No overlap between pieces.** Overlap protects sentences a fixed-size cut
slices in half; cutting at paragraphs and sentence ends never does that, so
it would only add repeated text to embed.

**No extra whole-post vector, and no tiny tails.** Every extra vector is one
more chance for a long post to score high by luck, so a last piece under 200
characters ("Follow me 🔔 #AI") joins the one before it.

**Lines of only hashtags or links are left out.** Tags like `#engineer`
pulled unrelated posts into "AI engineer" results and were picked as
answers. The card still shows them.

**Late chunking was turned down.** It gives each piece the context of the
whole post, but needs a long-context model (~3× the download, everything
re-embedded) and custom pooling code, and its gains come from small pieces,
not paragraph-sized ones.

**Changing how posts are cut re-embeds them once.** `PIECES_VERSION` is
stored with each post's vectors; a post stored under an older version is
embedded again, 8 passages per model call so the page stays responsive.

**The answer in a post is found at search time.** For the posts on screen,
the sentences of the best piece are embedded and scored against the query;
one is marked only if it beats its whole piece and has at least 6 words.
Otherwise a topic search marks a short line full of the query's words
("Save this for your AI engineering journey").

