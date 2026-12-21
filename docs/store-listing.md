# Chrome Web Store listing

The text to paste into the Chrome Web Store Developer Dashboard, field by field.

## Store listing

**Name:** SaveAndRead

**Summary** (up to 132 characters):
Search semantically on anything you save on the internet. Works with YouTube and LinkedIn today.

**Category:** Tools

**Description:**

Search semantically on anything you save on the internet. Works with YouTube and LinkedIn today.

You save videos and posts to come back to later, then can't find them when you need them. Type "how to prepare for an AI engineer interview" and SaveAndRead can find the interview story you saved last month, even if it never uses those words.

How it works:
1. Import YouTube: tick the playlists you want and click Import selected.
2. Import LinkedIn: open your Saved posts page, click Import saved posts and scroll through your posts.
3. Search: results come in two tabs, LinkedIn and YouTube, best match first.

Private by design:
Search runs on your computer. There is no account, no server and no tracking. The first search downloads the search model once (about 118 MB).

Optional: add your own YouTube API key for better video results. Video IDs are then sent to YouTube to fetch each video's details.

SaveAndRead is not affiliated with YouTube or LinkedIn.

**Screenshots** (1280×800): the search page with LinkedIn results and a highlighted answer; the popup; the YouTube tab.

## Privacy practices

**Single purpose:** Import the videos and posts you saved on YouTube and LinkedIn, and search them by meaning.

**Permission justifications:**
- *storage* — keeps your imported saves and settings on your computer.
- *alarms* — if you turn on the daily check (off by default), adds videos newly saved to the YouTube playlists you chose, once a day.
- *offscreen* — runs the search model in a hidden page to prepare new saves for search right after they are imported.
- *Content scripts on youtube.com and linkedin.com* — read your own playlists and your own Saved posts page when you import them.

**Remote code:** No. All code, including the model's engine, ships inside the extension. The model's weights are downloaded once as data.

**Data usage:** Collects *website content* (the titles and text of what you saved), kept only on your device. Not sold, not transferred to third parties, not used for anything but your search, not used for creditworthiness or lending.

**Privacy policy URL:** https://github.com/codereyinish/SaveAndRead/blob/main/docs/privacy.md
