# The websites inside the Haydar Systems phone app (owner, 2026-12-29)

**Decision.** The Haydar Systems phone app draws the daily pages itself. A page it does not have yet (bulk imports, price tiers, AI keys and other office pages) opens inside the app, already signed in.

- The app puts a mark (`window.__HAYDAR_APP__`) on the page before it loads. With the mark, a page leaves out its own top bar and tab bar, because the app draws them, and gives finished files (an invoice PDF) to the app, which opens the phone's share sheet.
- With the mark, the page also accepts the one-time sign-in code in its address (`#signin=`). Without it the rule stays as it was: only when the page was opened from one of our own websites. A link someone sends cannot set the mark, so it can never sign a person in to another account.
- The menus (`lib/nav.ts`) and the words of notifications (`lib/notice-words.ts`) of both websites are now files without page code, so the phone app reads the same ones. Nothing changes on the websites.

**Why.** Owner, on the app plan: rare office pages open the website, already signed in, at first.

**Where.** `apps/market-web` and `apps/web`: `lib/handoff.ts`, `lib/theme.ts`, `lib/nav.ts`, `lib/notice-words.ts`, `themes.css`; `apps/market-web/src/lib/save-file.ts`.
