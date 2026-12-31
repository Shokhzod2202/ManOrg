# HAYDAR SYSTEMS app: the arrival reminder (owner, 2026-12-30)

**Decision.** In Settings → This phone, "Remind me when I arrive" shows for people whose workplace uses it. It is off until the person turns it on: the app first says what it uses and why, then the phone asks. The phone itself watches for one circle around the workplace and tells the app only that the person came in. The server decides whether a planned shift is near and the person is not working yet; the message opens Today. A shift never starts by itself, and no place is sent or kept. The first production build leaves it out (`ARRIVAL_REMINDER`), because both stores review background location separately; the preview build has it.

**Why.** Spec section 9 asks for "You came to work. Start shift", triggered by location, in a native app, and the approved plan promises a reminder on arrival that never starts a shift by itself.

**Where.** `apps/systems/src/lib/arrival.ts`, `apps/systems/src/parts/arrival-row.tsx`, `apps/systems/app.config.ts`, `docs/native/systems-release.md`.
