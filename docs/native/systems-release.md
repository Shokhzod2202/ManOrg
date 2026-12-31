# HAYDAR SYSTEMS app: how to release it

The app is in `apps/systems` (React Native with Expo): one app for stores, distributors and producers. It
changes with the organization a person opens. It is a native app of its own and talks to the same API;
rare office pages open the website, already signed in. Store texts are in
[systems-store-texts.md](systems-store-texts.md). HayPay is released first
([haypay-release.md](haypay-release.md)): the two apps share the company accounts.

## Once

| What                                                                                             | Who           | Notes                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple Developer, Google Play and Expo accounts of the company                                    | Owner, Grok   | The same as for HayPay.                                                                                                                                                                                                             |
| `eas init` in `apps/systems`                                                                     | Grok          | Write the project ID it prints into `app.json` → `extra.eas.projectId`. It is a public value.                                                                                                                                       |
| An Android app `store.haydar.systems` in the same Firebase project                               | Grok          | Add its `google-services.json` to EAS as a **file** variable named `GOOGLE_SERVICES_JSON`, and the FCM V1 service key with `eas credentials`. Neither goes into git.                                                                |
| iPhone push key                                                                                  | EAS           | `eas credentials` makes it with the Apple account.                                                                                                                                                                                  |
| `APPLE_TEAM_ID` (already set for HayPay), `SYSTEMS_ANDROID_CERT_SHA256` in the API's environment | Grok          | Then links in messages to staff open the app. The fingerprint is in Play Console → App integrity (app signing key); add the upload key's too, with a comma, to test builds outside Play. Both are public values.                    |
| `NEXT_PUBLIC_PRIVACY_CONTACT` when building the store website                                    | Owner chooses | The address people write to about their data, shown on `/privacy`. Both stores expect one.                                                                                                                                          |
| Demo organizations in production                                                                 | Owner         | For the stores' reviewers: one demo store, one distributor and one producer with a few products and orders, trading only with each other, and one admin account in all three. Put the sign-in into the review form, never into git. |

## Every version

1. Raise `version` in `apps/systems/app.json`. The build number is raised by EAS.
2. `pnpm --filter @manorg/systems typecheck && pnpm --filter @manorg/systems test && pnpm --filter @manorg/systems bundle`
3. `eas build --profile preview --platform android` gives an APK to try on a real phone. For iPhone,
   use TestFlight.
4. Go through the list under "On a real phone".
5. `eas build --profile production --platform all`, then `eas submit --platform all`.
6. Release gradually: Google Play 10 %, then 50 %, then everyone; App Store "phased release". Stop if
   scanning, starting a shift, ordering or approving money has a problem.

A test server is chosen with `EXPO_PUBLIC_API_ORIGIN` in the build profile. Without it the app always
uses `https://haydar.store`.

The two old wrappers, `apps/mobile` and `apps/market-mobile`, were never released. Leave them until this
app is with everyone, then ask the owner before removing them.

## The arrival reminder

"You came to work. Start shift" needs background location, and both stores check that closely. It is
left out of the production build until the first version is accepted, so it cannot hold the release up.
The preview build has it.

To add it: set `ARRIVAL_REMINDER` to `1` in the production profile's `env` in `eas.json`, then

- Google Play: App content → Location permissions. Purpose: "Reminds a member of staff to start their
  shift when they arrive at their workplace." Google asks for a short video: Settings → Remind me when I
  arrive → our explanation → the phone's question → the message on arrival.
- App Store: write the same sentence in the review notes, with the demo organization that has it on.
- Change the "Location in the background" row below to "Only with the arrival reminder on; the phone
  tells the app that the person came in, nothing is sent or stored".

A workplace turns it on in the producer website's Settings, where its place is set.

## On a real phone

Everyone

- Sign in, switch between a store, a distributor and a producer: the tabs change with it.
- Each of the four looks, the largest text size, and each of the four languages.
- Lock on: close the app for six minutes; it asks for the face, finger or code.
- Turn off camera, location and messages in the phone's settings: everything else still works and says
  what is off.
- A link to `https://haydar.store/app/orders` in a chat opens the app.
- An office page (for example Reports) opens already signed in.
- Sign out: the lists are gone, and no message comes any more.

Store

- Scan ten products one after another; Stock in, Sold, Write off and Log Count.
- Airplane mode: open Stock, scan, log a count. Turn the connection on: it is saved once.
- Order from a supplier; send an order to a Manual supplier.
- A client pays in HayPay: the message arrives with the app closed. Approve from the message: it shows
  the amount, asks for the face or finger, and the client's pass opens.
- Reply to a chat message from the message itself.

Distributor

- Process an order to the end, confirm a payment, and add a price to a new store.
- The map: stores, Near me, and directions.

Producer

- Start, pause, resume and end a shift at the workplace, and try to start away from it.
- A task that needs a photo: only the camera opens. Finish one in airplane mode; it is sent later.
- Preview build: turn on Remind me when I arrive, close the app, and come to work before a planned
  shift. The message arrives; the shift starts only when Start shift is tapped.
- Log output, and look at today's orders before and after midnight: the list does not change.

## Privacy answers for both stores

The public page is `https://haydar.store/privacy`. Deleting an account without the app:
`https://haydar.store/app/settings`.

| Question                              | Answer                                                                                                    |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Tracking across other companies' apps | No                                                                                                        |
| Advertising or analytics tools        | None                                                                                                      |
| Name, email, phone number (optional)  | Collected, linked to the account, to run the app                                                          |
| Precise location                      | Used while the app is open, to check a shift's start and on the map; not stored ("processed ephemerally") |
| Location in the background            | No, while the arrival reminder is left out (above); Android's permission is blocked in `app.json`         |
| Orders, payments, shifts, messages    | Collected, linked, to run the app; they belong to the organization                                        |
| Photos                                | Those the person takes for tasks, products and messages, or picks as a payment proof                      |
| Card or bank card data                | None                                                                                                      |
| Device identifiers                    | The address for messages (push token), only after the person allows it                                    |
| Sent encrypted                        | Yes (HTTPS)                                                                                               |
| People can delete their data          | Yes, in the app and on the website                                                                        |
| Encryption (Apple)                    | Only the phone's own system encryption: exempt (`usesNonExemptEncryption: false`)                         |

What is ordered and paid in the app are goods between businesses, by bank transfer, so the stores' own
in-app payment does not apply.

A Korean privacy or legal advisor should read the privacy page before the public release (see also
spec section 12).
