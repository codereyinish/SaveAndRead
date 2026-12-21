# Chrome Web Store listing

The text to paste into the Chrome Web Store Developer Dashboard, field by field.

## Store listing

**Name:** SaveAndRead

**Summary** (up to 132 characters):
Search what you saved on YouTube and LinkedIn by meaning. Runs in your browser; your saves never leave it.

**Category:** Productivity

**Description:**

You save videos and posts to come back to them, then can't find them again. SaveAndRead imports what you saved on YouTube and LinkedIn and lets you search it by meaning, not just by words in the title.

Type "how to prepare for an AI engineer interview" and it finds the interview experience post you saved last month, even if it never uses those words. Results come in two tabs, LinkedIn and YouTube, each ranked best first. In a long LinkedIn post, the sentence that answers your search is highlighted.

How it works:
• Import your YouTube playlists from the extension, and your LinkedIn saved posts from LinkedIn's Saved posts page with one click.
• A small search model runs on your computer. Your saves and your searches are never sent anywhere.
• Optionally add your own YouTube API key to bring in each video's description, for better results.

SaveAndRead has no account, no server and no tracking.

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
