# SaveAndRead

Search everything you have saved, by meaning.

## The problem

When you set out to learn a topic, the best material is often already in your
saves — a video in YouTube Watch Later, a post in LinkedIn saved items. A web
search ignores all of it, and sorting hundreds of saves by hand takes longer
than the learning itself.

## What it does

You type what you're after, such as *"learn AI agents"*, and get back your
own saves closest in meaning, even when they share no words with what you
typed. Each result links to the original video or post.

## How saves get in

A Chrome extension reads your saved lists from the pages you are already
logged in to.

**First import**

- **YouTube Watch Later** — the extension opens your Watch Later page and
  scrolls through it on its own.
- **LinkedIn saved posts** — open your Saved posts page and go down it as far
  back as you want: click "Show more results" while it's there, then keep
  scrolling. The extension reads each save as it appears, without clicking
  anything: a post's author, full text, date and ID, or a saved link's title
  and website.

**Later saves** are picked up when you click Save, or by a quick sync that reads
only the newest items and stops at the first one it already has.

**Links back** are built from each item's ID:
`linkedin.com/feed/update/urn:li:activity:…` and `youtube.com/watch?v=…`.

## What it does not do

- No screen recording or screenshots — it reads page content, not pixels.
- No scraping of public LinkedIn pages.
- No hidden background tabs browsing LinkedIn for you, and no bulk fetching of
  posts. Importing LinkedIn stays at the pace of your own scrolling.

## Privacy

- The extension runs only on YouTube playlist pages and your Playlists page,
  and nowhere else on YouTube.
- It reads page content only — never cookies or passwords.
- Everything stays on your machine.
- The code is open, so you can check all of the above.

## Roadmap

| # | Milestone | Status |
|---|---|---|
| 1 | Extension skeleton | Done |
| 2 | Import YouTube Watch Later to `saves.json` | Done |
| 3 | Import LinkedIn saved posts to `saves.json` | Next |
| 4 | Search by meaning, on your machine | Done |
| 5 | Capture new saves when you click Save | |
| 6 | Sync across devices, including phone | |

## Run the extension

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `extension/` folder.
3. Click the SaveAndRead icon:
   - **Search your saves** — type and press Enter; the search page opens and
     lists your saves closest in meaning, ten at a time.
   - **Your playlists** — a scrollable list of every playlist with its cover
     and a checkbox. **↻ Refresh** reads them from your Playlists page; tick
     the ones you want and **Import selected** imports them one by one. Your
     ticks are remembered.
   - **Stop import** — ends a running import; what was imported is kept.

   Each import closes its tab when done. A video found in several playlists is
   stored once, with every playlist name. Shorts are recorded too.
