# 🍅 TomatoFocusExt

**A Pomodoro timer for Chrome that blocks distracting sites while you focus, and opens them again on your break.**

> 🤖 **100% vibe-coded.** Every line of code in this repo was written by **Claude Opus 5.5** (Anthropic's AI model) from plain-English prompts. No human wrote any of the code. I described the problem ("I keep opening Facebook, Reddit and Instagram while waiting for AI answers"), and Claude designed, built and tested the extension.

<p align="center">
  <img src="screenshots/popup.png" alt="Focus Tomato popup" width="300">
  &nbsp;&nbsp;
  <img src="screenshots/blocked-page.png" alt="Block page" width="460">
</p>

## Why?

While waiting for an AI to answer, it's easy to "just check" Facebook, Messenger, Reddit or Instagram, and then lose 20 minutes. Focus Tomato blocks those sites during focus time and gives them back during breaks, so you never have to decide in the moment.

## Features

- ⏱️ **Pomodoro cycle**: 25 min focus → 5 min break, with a 15 min long break after every 4 sessions (all times can be changed)
- 🚫 **Site blocking during focus**: Facebook, Messenger, Instagram, Reddit and YouTube are blocked by default, and you can add any site
- 🔁 **Automatic switching**: phases start by themselves, and you get a notification when each one ends
- ↩️ **Return to the page you wanted**: when the break starts, a blocked tab goes back to the site you tried to open
- 🔒 **Strict mode**: no pause, skip, reset or unblocking during focus
- 🔢 **Badge timer**: minutes left are shown on the toolbar icon (red = focus, green = break)
- 📊 **Daily stats**: focus sessions finished and distractions blocked today
- 🪶 **No tracking and no servers**: everything stays in your browser

## Install (2 minutes)

It isn't on the Chrome Web Store, so you load it yourself:

1. **Download**: click the green **Code** button → **Download ZIP**, then unzip it.
   *(Or `git clone https://github.com/DNTT-1603/TomatoFocusExt.git`)*
2. Open **`chrome://extensions`** in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the unzipped `TomatoFocusExt` folder (the one that contains `manifest.json`).
5. Click the 🧩 puzzle icon and **pin** Focus Tomato.

Keep the folder after installing, because Chrome loads the extension from it.

It also works in other Chromium browsers such as **Edge**, **Brave** and **Opera**.

## How to use

1. Click the 🍅 icon → **Start focus**.
2. Work. If you open a blocked site, you see a "Stay focused" page with a countdown.
3. When the timer ends, the break starts and your sites open again.
4. To add a site, type its name (e.g. `x.com`) and press **+**, or use **"Block this site"** while you are on that site.
5. Use **Settings** to change times, auto-start and strict mode.

## How it works (technical)

| Part | What it does |
|---|---|
| `declarativeNetRequest` dynamic rules | When focus starts, it adds one redirect rule per site, e.g. `^https?://([^/]*\.)?reddit\.com(:[0-9]+)?(/.*)?$`. Chrome sends matching page loads to `blocked.html#<original-url>`. The rules are removed when the break starts. |
| `chrome.tabs` | Tabs that are already open on a blocked site are redirected when focus starts, because rules only catch new page loads. |
| `chrome.alarms` + `chrome.storage` | Keep track of the phase end time, even when Chrome stops the background script or restarts. |
| `blocked.html` | Shows the countdown and watches for the break, then sends you back to the original URL. |

Files:

```
manifest.json    Extension config (Manifest V3)
background.js    Pomodoro cycle + blocking rules
popup.html/js/css    Timer, site list, settings
blocked.html/js/css  "Stay focused" page
icons/           Toolbar icons
```

### Permissions, and why each one is needed

- `declarativeNetRequest` + `<all_urls>`: to redirect blocked sites to the block page
- `tabs`: to find tabs that are already open on a blocked site
- `alarms`: to end each phase on time
- `storage`: to save your settings, site list and timer
- `notifications`: for the "Focus done" and "Break is over" alerts

## Known limits

- Only works in the browser it's installed in. Phone apps and other browsers are not blocked.
- Incognito is not blocked unless you allow the extension there (Extension details → *Allow in Incognito*).
- You can still turn the extension off at `chrome://extensions`. Strict mode can't stop that.
- When a break ends, a YouTube video in an open tab is closed, and it starts from the beginning when the next break starts.

## Contributing

Issues and pull requests are welcome. Vibe-coded contributions are fine too 😄

## Credits

- **Code:** 100% written by [Claude](https://www.anthropic.com/claude) **Opus 5.5** by Anthropic, through vibe coding
- **Idea & prompts:** [DNTT-1603](https://github.com/DNTT-1603)
- "Pomodoro®" is a registered trademark of Francesco Cirillo. This project is not affiliated with it.

## License

[MIT](LICENSE): free to use, change and share.
