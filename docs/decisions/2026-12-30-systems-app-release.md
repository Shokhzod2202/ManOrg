# HAYDAR SYSTEMS app: links, privacy page and release guide (owner, 2026-12-30)

**Decision.** Links to `/app`, `/join`, `/bakery/app` and `/bakery/join` on haydar.store open the HAYDAR SYSTEMS app when it is installed. An Android app is named only once its own fingerprint is set (`SYSTEMS_ANDROID_CERT_SHA256`), so HayPay can be released first. A public page, `/privacy`, says in four languages what the system keeps about the people who work with it; the app's sign-up and Settings link to it. HayPay keeps its own page.

**Why.** The owner chose HayPay first, then HAYDAR SYSTEMS, and asked to "Make the code ready to deploy fully." Both stores ask for a public privacy page, and staff and shoppers have different things kept about them.

**Where.** `apps/api/src/devices/app-links.controller.ts`, `apps/market-web/src/app/privacy/page.tsx`, `docs/native/systems-release.md`, `docs/native/systems-store-texts.md`.
