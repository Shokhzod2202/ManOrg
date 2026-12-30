# HayPay privacy page, and posters that open the app (owner, 2026-12-29)

**Decision.** A public page, `/client/privacy`, says in four languages what HayPay keeps, for how long, who sees it, and that the location is not kept. Sign up and Settings link to it. The address for questions comes from `NEXT_PUBLIC_PRIVACY_CONTACT` and is left out until it is set. A store's QR poster and message links open the HayPay app when it is installed: the website names the app in `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`, from two public settings. Until they are set, both answer "not found" and the links open the website as before.

**Why.** The native apps plan the owner approved: "A public privacy policy page that says what is stored, for how long, and that location is not kept."

**Where.** `apps/client-web/src/app/privacy`, `apps/client-web/src/lib/privacy-text.ts`, `apps/api/src/devices/app-links.controller.ts`, `apps/market-web/next.config.ts`.
