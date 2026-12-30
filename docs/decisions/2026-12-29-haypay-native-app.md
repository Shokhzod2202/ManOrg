# HayPay is a native phone app (owner, 2026-12-29)

**Decision.** HayPay gets its own iPhone and Android app, built with React Native and Expo in this repository, with its own screens and the same server and permission checks as the website. It scans with the phone's camera, keeps an encrypted copy of the person's lists so they open without a signal, sends what was scanned offline once when the signal returns, asks for the face, fingerprint or phone code if the person wants that, and gets messages. Paying and sending a transfer always need a connection. Permissions are asked once, at the moment they are used, and nothing else stops working when one is refused. The app ID is `store.haydar.haypay`. The website stays as it is.

**Why.** The owner: "The app should be native and separate code not a wrap of current Websites. It should use native features like notifications, only one time approvals, local database, security, camera features, speed, location etc." and, on the plan's question which app comes first, "Ok HayPay".

**Where.** `apps/haypay`, `packages/app-core` (the parts both native apps share), `docs/native/haypay-release.md`, `docs/native/haypay-store-texts.md`.
