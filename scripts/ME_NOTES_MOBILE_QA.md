# ME Notes: mobile ship acceptance QA (2026-12-30)

Baseline: production merge `27f7fb0ac12173a0276088a5deb6ddb81462e863` (PR #81).

The published static app loaded in a real cloud browser and correctly required a Telegram-verified session. All four original navigation controls were visible. A physical Android Telegram WebView/device was **not available**, and this is not a claim of verification on a physical device. No authenticated real account, real transactions, bot credentials, or live server writes were used.

A separate Chromium 158 test ran the **full original source app**, not a rewritten miniature widget, at 393×852 with mobile viewport and touch support. All routes were explicitly intercepted: local source assets were served at `https://me-notes.qa`, a synthetic Telegram WebApp was mocked, API reads were fulfilled in memory, service workers were blocked, every unexpected network call was denied, and all POST requests were forbidden. No network calls were forwarded to the real API. Results:

- Native modal opened full-screen at x=0, y=0, width=393, height=852; compact home card and four primary tabs remained. Opening focused the back button; closing restored focus to the compact entry.
- All four seasonal SVG states, night mode, sail-color selection, calm mode, and five sample GIF decodes passed. The confirmed synthetic stage stayed `Tinch suv`; the three unlocked islands stayed unchanged across sample stages, including `Yangi ufq`.
- Water touch ripple passed without stage changes or horizontal overflow. Touch tap, touch-drag and six-star collection reached 6/6, reset reached 0/6, and closing the game returned to the real ship. Modal close, mocked Telegram BackButton callback and keyboard Escape all worked.
- Synthetic net balance, income and expense remained 800,000 / 1,000,000 / 200,000 so‘m.
- Exactly six mocked GET requests (`workspaces`, `ledger`, `ship`, `calendar`, `months`, `account-status`), zero POSTs, zero unexpected calls, zero JavaScript errors.
- Existing `node --test tests/me-notes-ship-ui.test.cjs` passed 11/11.

## Reproduce

Use a disposable checkout with Node and Playwright installed, not the live service:

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node scripts/me-notes-mobile-qa.mjs
```

If the browser and Playwright are installed elsewhere, set `PLAYWRIGHT_MODULE` to the absolute Playwright ES module path and `CHROMIUM_EXECUTABLE` to an authorized headless Chromium executable. An optional `QA_CHROMIUM_MODULE` pointing to an installed `@sparticuz/chromium` JS entry also supports a standalone headless executable. The QA script keeps npm/browser dependencies outside the repository in the original test environment; no credentials or binaries are checked in. No production changes are required to run this test.

Remaining external acceptance: open the current ME Notes mini app in a physical Android Telegram client; confirm the modal and Telegram native BackButton behave as in this isolated Chromium test. Neither these mocked API reads nor the public static-load check asserts a real Telegram login or actual user balance.
