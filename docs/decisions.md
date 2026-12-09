# Decisions

✅ chosen · ❌ turned down · ⏸ later, if needed — with the one-line reason.

```
How do we get the saves?
├── Official APIs
│   └── ❌ YouTube's API can't read Watch Later; LinkedIn has none for saved posts
├── Screen recording
│   └── ❌ loses links, error-prone
├── Scrape public LinkedIn pages
│   └── ❌ login walls, blocking, against LinkedIn's terms
└── ✅ Chrome extension reads the pages you're logged in to
    ├── YouTube Watch Later
    │   ├── ❌ read ytInitialData — holds only the first 100 videos
    │   └── ✅ scroll to the end, then read the page HTML — has all of them
    ├── YouTube playlists (named playlists are often the best-curated saves)
    │   ├── ❌ open each video — one page load per video, looks like a bot
    │   ├── ✅ one playlist page at a time, same scroll-and-read
    │   ├── ❌ import all playlists blindly — 223 playlists, mostly gym and recipes
    │   ├── ✅ "This playlist" + a playlist checklist (ticks remembered)
    │   │   ├── ❌ checklist on its own page — one more place to go
    │   │   └── ✅ checklist inside the popup, scrollable, with covers
    │   ├── Covers: YouTube loads a tile's image only once it's on screen
    │   │   ├── ❌ build from the first video's link — many tiles have none
    │   │   ├── ❌ sync the popup's scroll with the page — popup closes on any click
    │   │   └── ✅ Refresh sweeps the page one screen at a time, then reads covers
    │   ├── ❌ expand a playlist to peek at its videos — cramped in a popup, and
    │   │      needs youtube.com access; cover + name is enough to recognise one
    │   ├── ✅ Stop button; closing the import tab also stops it
    │   ├── ✅ a video in several playlists = one save listing every playlist name
    │   ├── ✅ Shorts recorded too, tagged type: "short"
    │   └── ✅ multi-playlist imports skip per-playlist downloads — would flood Downloads
    └── LinkedIn saved posts
        ├── ❌ extension scrolls by itself — automation can get accounts restricted
        └── ✅ you scroll, extension only reads — looks like normal browsing

How much access does the extension get?
├── ✅ content scripts only on YouTube playlist pages and your Playlists page;
│      saves files like a download link, so no "downloads" permission
└── ✅ "storage" — keeps saves (and later, vectors) inside the extension

What does the user get?
├── ❌ a search box — still leaves the sorting to you
└── ✅ a study plan: your own saves, picked and ordered basic → advanced, gaps flagged

How do we build the plan?
├── ❌ send every title to a chat model — slow, varies run to run,
│      burns free limits, breaks as the library grows
└── ✅ two steps
    ├── 1. FIND matches by meaning → embedding model
    │   ├── What text represents a save?
    │   │   ├── ✅ title + channel — one save = one chunk, no splitting
    │   │   └── ⏸ + description — Watch Later page doesn't show it; would come
    │   │          from the YouTube Data API (~20 requests for 982 videos).
    │   │          Noisy and long, so keep first sentences + chapter titles.
    │   │          Added only if evaluation shows titles miss results
    │   ├── ❌ bge-small-en — English only (29 of 982 titles are Hindi/Nepali)
    │   ├── ❌ all-MiniLM — weaker at search
    │   ├── ⏸ EmbeddingGemma — more accurate but ~2× the size; backup if e5 misses
    │   └── ✅ multilingual-e5-small — trained for search, ~100 languages,
    │          ~120 MB, runs in Chrome: free, private, offline
    └── 2. ORDER the top ~40 into a plan → chat model
        ├── ❌ drive free ChatGPT/Claude accounts — against their terms,
        │      can get accounts flagged
        ├── ❌ Claude Haiku API — not free (~half a cent per plan)
        ├── ❌ Chrome's built-in model — too small to read the matches reliably
        └── ✅ Gemini free tier, user's own key — free, large enough
               trade-off: Google may use free-tier content; only the
               matched titles are sent, never the whole library
```
