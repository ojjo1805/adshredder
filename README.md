# AdShredder by Mojo

A lightweight, no-nonsense Manifest V3 ad, popup, and video ad blocker for Chromium browsers.

I built AdShredder because I got tired of two things: commercial blockers adding "acceptable ads" whitelists and corporate tracking, and intrusive video ads, popunders, and broken placeholder boxes ruining everyday browsing.

Everything runs 100% locally in your browser. No telemetry pings, no backend server, no account required, and no paid whitelists.

---

## What it does

### 1. Multi-Ruleset Native DeclarativeNetRequest Engine (11,600+ Domains)
Blocks ad exchanges, regional publisher sales houses, popunder redirectors, and trackers directly in Chromium's C++ network layer across 4 indexed MV3 rulesets:
- **Global, Gaming & Adult Ad Networks** (`ruleset_ads`): Major global display/video exchanges, gaming SSPs, and adult ad networks.
- **Worldwide Regional Ad Sales Houses** (`ruleset_regional`): Covers regional media networks across DACH (Ströer, Ad Alliance, Media Impact, Burda, Goldbach, IQ Digital, Traffective, Yieldlove, Ringier/Admeira), France, Italy, Spain/LATAM, Benelux, Poland, Czech/Slovak, Romania, Russia/CIS, Turkey, MENA/Iran, China, Japan, Korea, India, and Southeast Asia.
- **Popunder & Forced-Redirect Shield** (`ruleset_popups`): Stops popunder and redirect domains before they load, including `main_frame` popunder tabs.
- **Trackers & Ad Patterns** (`ruleset_trackers`): Blocks session recorders, telco/ID trackers, and common ad/VAST/popunder script paths.

### 2. Behavioral Popunder, Click-Hijack & YouTube Defuser
Runs directly in the page context (`world: "MAIN"`, across all frames including embedded video players):
- Intercepts unprompted popups, real-click cross-origin popunders, `about:blank` redirect popunders, synthetic `<a target="_blank">.click()`, and hidden `<form target="_blank">.submit()` popunders while keeping legitimate downloads, buttons, webmail, payments, and OAuth intact.
- Neutralizes transparent fullscreen and video-player clickjacking overlays incrementally with zero layout thrashing.
- Smoothly accelerates and skips YouTube video ads while preserving your preferred playback speed and automatically dismissing anti-adblock modals.

### 3. Cosmetic Element Collapsing
Applies declarative CSS rules at `document_start` to collapse leftover ad containers, gray boxes, and loading placeholders down to 0px so pages reflow cleanly.

### 4. Right-Click Element Shredder & Visual Picker
- Right-click any annoying element (including inside embedded iframes) and select **AdShredder by Mojo -> Shred this element**, or start the visual Element Picker from the popup.
- Adjust selection depth live with **Parent / Child** controls (buttons, `ArrowUp`/`ArrowDown`, or mouse wheel).
- Rules save locally in `chrome.storage.local` with instant live undo when disabled or removed.

### 5. Local Report Queue (Batch Diagnostics)
- Right-click any slipped ad or broken overlay and select **Add element to Report Queue**.
- Collects technical-only metadata (domain, path without query params, selector, parent chain, iframe host, dimensions) strictly inside local browser storage.
- Review your queue anytime in the **Queue** tab and export everything together in 1 click as a GitHub Issue or Markdown clipboard report.

---

## Browser Support

Works out of the box on all modern Chromium-based browsers:
- Google Chrome
- Brave Browser
- Opera & Opera GX
- Microsoft Edge
- Vivaldi / Arc

---

## Install & Development

### For Users
Install directly with 1 click from the [Chrome Web Store](https://chromewebstore.google.com/detail/adshredder-by-mojo/fhopbflmgfahghekojgpfingpahlmbde). Store installations update automatically in the background whenever a new release is approved.

### Running from source (unpacked)
1. Clone the repo:
   ```bash
   git clone https://github.com/ojjo1805/adshredder.git
   cd adshredder
   ```
2. Install dependencies:
   ```bash
   pnpm install
   ```
3. Build and verify:
   ```bash
   pnpm run typecheck
   pnpm run build
   pnpm test
   ```
4. Refresh upstream filter lists (optional):
   ```bash
   pnpm run update-lists
   pnpm run build
   ```
5. Load in your browser:
   - Open `chrome://extensions/`
   - Enable **Developer mode**
   - Click **Load unpacked** and select `./dist`

---

## Support & Donations

AdShredder is completely free and open source. If it saves your sanity while browsing and you want to support independent development:

- **Ko-fi:** [https://ko-fi.com/mojo1805](https://ko-fi.com/mojo1805)
- **Crypto Portal:** [https://nowpayments.io/donation/adshredder_mojo](https://nowpayments.io/donation/adshredder_mojo)

Direct Wallets:
- **BTC:** `bc1qcudwfqpsjqlrwqrn8qrmuyl2tg4nmcnyv27nx4`
- **ETH:** `0x0daCbcc3B449e3bD7f49ED64F85C16a271fA7f06`
- **SOL:** `AAY9oCC2rKKzofpJvPw2ocnqJPTg26AMaBhDTqxJE3F3`
- **DOGE:** `DDwXee7WVSwDayUqe7x3PN5nXeuKMyDj3p`

---

## License
MIT License. If you run into a broken site or layout glitch, feel free to open an issue or PR.
