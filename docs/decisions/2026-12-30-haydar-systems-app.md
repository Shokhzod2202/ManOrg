# The HAYDAR SYSTEMS phone app (owner, 2026-12-30)

**Decision.** One native app (`apps/systems`, React Native with Expo) for producers, stores and distributors. It changes with the organization that is open.

- The five tabs, their order and the other pages come from the websites' own menus. The four looks have the websites' colours, and the floating bar is 66 px high; Classic sits along the edge. Switching the organization switches the tabs.
- Drawn by the app first: sign-in, making or joining an organization, Today (actions needed, chats, own shift, tasks), Tasks, Notifications, Settings. Every other page opens the website inside the app, already signed in, until the app has it.
- Start, Pause, Resume and End shift always need a connection, because the server records the time. Location is read once for a press, only where the workplace checks it, and is not kept.
- A task's photo comes from the app's camera only. Without a signal it waits on the phone and is sent once, with a new one-photo code asked for at that moment; the server still decides.
- Copies for reading without a signal are kept per organization and erased on sign-out.
- The app asks about messages itself first; "Not now" hides the question for 7 days.

**Why.** Owner: "We will have one App as Haydar Systems(current haydar.store) with Producer, Store, Distributor Organization types. And Second App as HayPay."

**Where.** `apps/systems`, `packages/app-native`, `docs/native/systems`.
