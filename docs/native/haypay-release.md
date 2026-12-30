# HayPay app: how to release it

The app is in `apps/haypay` (React Native with Expo). It is a native app of its own, not a window on
the website, and talks to the same API. What is needed once is on top; what is done for every version
is below it. Store texts are in [haypay-store-texts.md](haypay-store-texts.md).

## Once

| What                                                                   | Who           | Notes                                                                                                                                                                                                              |
| ---------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Apple Developer account in the company's name                          | Owner         | Apple asks for the company's D-U-N-S number.                                                                                                                                                                       |
| Google Play Console account in the company's name                      | Owner         |                                                                                                                                                                                                                    |
| Expo account (organization), then `eas init` in `apps/haypay`          | Grok          | Write the project ID it prints into `app.json` → `extra.eas.projectId`. It is a public value.                                                                                                                      |
| Firebase project with an Android app `store.haydar.haypay`             | Grok          | Needed for messages on Android. Add its `google-services.json` to EAS as a **file** variable named `GOOGLE_SERVICES_JSON`, and its FCM V1 service key with `eas credentials`. Neither goes into git.               |
| iPhone push key                                                        | EAS           | `eas credentials` makes it with the Apple account.                                                                                                                                                                 |
| `APPLE_TEAM_ID`, `HAYPAY_ANDROID_CERT_SHA256` in the API's environment | Grok          | Then a store's QR poster opens the app. The Android fingerprint is in Play Console → App integrity (app signing key); add the upload key's too, with a comma, to test builds outside Play. Both are public values. |
| `NEXT_PUBLIC_PRIVACY_CONTACT` when building the HayPay website         | Owner chooses | The address people write to about their data, shown on `/client/privacy`. Both stores expect one.                                                                                                                  |
| A demo store and a demo client account in production                   | Owner         | For the stores' reviewers: a store with a few products, HayPay on and "can scan anywhere", and a client with coupons there. Put the sign-in into the review form, never into git.                                  |

## Every version

1. Raise `version` in `apps/haypay/app.json`. The build number is raised by EAS.
2. `pnpm --filter @manorg/haypay typecheck && pnpm --filter @manorg/haypay test && pnpm --filter @manorg/haypay bundle`
3. `eas build --profile preview --platform android` gives an APK to try on a real phone. For iPhone,
   use TestFlight.
4. Go through the list under "On a real phone".
5. `eas build --profile production --platform all`, then `eas submit --platform all`.
6. Release gradually: Google Play 10 %, then 50 %, then everyone; App Store "phased release". Stop if
   scanning, paying or the pass has a problem.

A test server is chosen with `EXPO_PUBLIC_API_ORIGIN` in the build profile. Without it the app always
uses `https://haydar.store`.

## On a real phone

- Scan ten items one after another; the beep, the light, and typing a code.
- Airplane mode: open Transfers and a receipt; scan two items (they wait as "Checking…"); turn the
  connection on: each is added once.
- Pay by transfer: copy the account, choose a screenshot, "I have sent it", approve in the store.
- The pass: it turns the screen bright, and opens in airplane mode after it was paid.
- A message arrives when the transfer is approved, with the app closed; a tap opens the purchase.
- A store's QR poster with the phone's own camera opens the app at that store.
- Lock on: close the app for six minutes; it asks for the face, finger or code.
- Turn off camera, location and messages in the phone's settings: everything else still works and says
  what is off.
- Largest text size, and each of the four languages.
- Delete the account; the app is signed out.

## Privacy answers for both stores

The public page is `https://haydar.store/client/privacy`. Deleting an account without the app:
`https://haydar.store/client/app/settings`.

| Question                               | Answer                                                                                          |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Tracking across other companies' apps  | No                                                                                              |
| Advertising or analytics tools         | None                                                                                            |
| Name, phone number, email (optional)   | Collected, linked to the account, to run the app                                                |
| Precise location                       | Used once while the app is open to find the store; not stored (Google: "processed ephemerally") |
| Purchase history, messages with stores | Collected, linked, to run the app                                                               |
| Photos                                 | Only the transfer screenshot the person picks; no access to other photos                        |
| Payment details                        | The bank account a person types for a refund. No card data                                      |
| Device identifiers                     | The address for messages (push token), only after the person allows it                          |
| Sent encrypted                         | Yes (HTTPS)                                                                                     |
| People can delete their data           | Yes, in the app and on the website                                                              |
| Encryption (Apple)                     | Only the phone's own system encryption: exempt (`usesNonExemptEncryption: false`)               |

Purchases are goods taken from a physical store and paid by bank transfer, so the stores' own
in-app payment does not apply.

A Korean privacy or legal advisor should read the privacy page before the public release (see also
spec section 12).
