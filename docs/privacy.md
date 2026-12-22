# SaveAndRead privacy policy

SaveAndRead lets you search the videos you saved on YouTube and the posts you saved on LinkedIn by what they mean. Everything it does happens in your own browser. It has no server, no account and no analytics, and it never sends your saves to anyone.

## What it reads

- **Your YouTube playlists**, from youtube.com, when you click *Import selected* or *Refresh* in the extension, and, only if you turn on *Check ticked playlists daily*, once a day for the playlists you ticked, to add videos saved since: each video's title, channel, link and thumbnail address.
- **Your LinkedIn saved posts**, from your LinkedIn *Saved posts* page, only after you click *Import saved posts* on that page: each post's author, text, date and link, and the title and website of saved links.

It reads only those pages, and only when you start an import or have turned on the daily check.

## Where it keeps it

Your saves, and the numbers the search model computes from them, are stored in your browser's own storage for the extension (`chrome.storage.local` and IndexedDB). They stay on your computer. Removing the extension deletes them.

## What it connects to, and why

- **YouTube Data API** (`www.googleapis.com`), after you import YouTube saves: to fetch each saved video's description, publish date and length. The request carries the video ids and an API key, SaveAndRead's own or yours if you add one, nothing else.
- **Hugging Face** (`huggingface.co`), once: to download the open search model (`multilingual-e5-small`). Your browser then keeps it, and all searching runs on your computer. No saves or searches are sent.
- **YouTube thumbnails** (`i.ytimg.com`): to show the picture of each video in your search results, as YouTube itself does.

Nothing else leaves your browser. SaveAndRead does not sell, share or transfer your data, and does not use it for anything but your own search.

## Your YouTube API key

Adding your own is optional. If you add one, it is stored in the extension's storage on your computer and is sent only to the YouTube Data API.

## Questions

Open an issue at https://github.com/codereyinish/SaveAndRead/issues.
