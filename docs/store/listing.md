# Chrome Web Store listing

Copy this into the developer dashboard. Nothing here ships in the package.
The short summary comes from `description` in `manifest.chrome.json`.

## Description

Organize a YouTube playlist, including Watch Later, from an Organize button on the playlist page.

- Sort by topic with AI: groups and orders videos using your own Sort prompt, and adds group headings showing the time left to watch.
- Sort by learning order with AI: combines courses on the same subject into one path, taking the first lesson of each, then the second. Up to 150 videos.
- Edit the AI prompt before each run.
- Sort by duration, title, channel or upload date. No API key needed.
- Remove duplicate videos, after you confirm or as an option of an AI sort.
- Copy a playlist into a private playlist you own.

Choosing a sort reorders the real playlist straight away. There is no preview and no undo.

The AI sorts need your own API key from Anthropic, OpenAI, Google Gemini, OpenRouter or a compatible server, or a local Ollama. The provider may charge you for requests.

Privacy: there is no developer server or tracking. Your settings stay in your browser, and video details go only to the AI provider you choose.

This extension uses YouTube's unofficial internal API, so a change at YouTube can break it. It is not affiliated with or endorsed by YouTube or Google.

## Screenshots (1280×800, in upload order)

1. `screenshot-1-headings.png`
2. `screenshot-2-learning-order.png`
3. `screenshot-3-popup.png`
