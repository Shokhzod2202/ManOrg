# Unmanned store security: build plan

Decided 2026-12-16 (owner, on a call): this is the step-by-step plan for automated security in
the owner's unmanned store. Anyone can walk in, take products and pay at a self-checkout
kiosk/POS with nobody on staff. Today the cameras only notice motion and people, and staff look
at the footage by eye now and then, so most theft is never seen.

The goal is **quiet alerts to the store admin's phone**, with the clip attached, when someone
seems to leave with products without paying. Customers never hear an alarm and are never
accused by the system: a person always watches the clip and decides.

A second, shopper-facing track makes the monitoring visible in a friendly way: when a bank
transfer is confirmed, the store speaker thanks the shopper out loud (see
[Shopper track](#shopper-track-transfer-confirmed-out-loud-and-visible-monitoring)).

**Built so far (2026-12-31):** a base version of phases 1 and 2 in
[`tools/store-guard/`](../tools/store-guard/README.md), tested only with pretend events
([decision](decisions/2026-12-31-store-guard-base.md)). Phase 0 is setting up the real cameras.

**For agents**

- This page is a plan. Build a phase only when the owner asks for it, and record each choice you
  make as its own file in [`decisions/`](decisions/README.md).
- The repository is public. Never commit camera addresses, IP addresses, passwords, RTSP links
  with credentials, the store's address, Telegram tokens or any other secret. Use environment
  variables and keep real values on the store's computers only.
- Write everything camera-agnostic: cameras are RTSP/ONVIF sources in config, never a brand in
  code (see [Production kit](#production-kit-the-same-box-in-every-store)).
- Free and open source software only, unless the owner says otherwise. Check each library's
  licence before it ships inside ManOrg (see [Licences](#licences)).
- Be honest in every message and screen: this flags likely problems for a person to check. It
  does not catch thieves by itself.

## What we have today (owner, 2026-12-16)

- **Cameras:** 3 TP-Link Tapo Wi-Fi cameras, with 4 to 5 more planned. Wired cameras record to a
  recorder box; they are hard to use but usually expose an RTSP stream too.
- **Checkout:** an unmanned kiosk/POS that runs on a **Windows** machine. Every sale is logged
  with its time on the POS provider's website. There is no open API.
- **Sales data:** the owner already scrapes the POS website every 6 hours.
- **Computers:** the shop PC is weak and cheap. The owner is willing to buy hardware for better
  security.
- **Customers:** early trials must not scare anyone. No sirens, no speaker warnings, alerts to
  the admin only.

## How it fits together

```text
Tapo / wired cameras ──RTSP──► Frigate (mini PC, object detection, zones, clips)
                                   │ events (MQTT)
POS (Windows) ──screen text──►  store-guard (small service on the mini PC)
POS website ──hourly scrape──►     │ matches visits with sales
                                   ▼
                     quiet alert to the admin's phone (Telegram), with clip
                                   ▼ later
                     ManOrg: loss-prevention events in the store app (premium)

ManOrg deposit alert ──"payment confirmed"──► store-guard ──► store speaker (shopper track)
```

- **Frigate** ([frigate.video](https://frigate.video), MIT licence) is a free network video
  recorder with real-time object detection. It reads the cameras, finds people and objects,
  records clips, and publishes an event for each tracked object, with the zones it entered.
- **store-guard** is the small piece we write. It listens to Frigate's events, reads POS sales,
  applies the rules below and sends alerts. Proposed home: `tools/store-guard/` (Python), outside
  the pnpm apps, so it can run on the store's mini PC without the rest of ManOrg.

## Hardware (rough prices, December 2026; check before buying)

| Item                                                   | Why                                                            | Rough cost              |
| ------------------------------------------------------ | -------------------------------------------------------------- | ----------------------- |
| Mini PC with an Intel N100 or newer, 16 GB RAM         | Runs Frigate; its built-in Intel GPU does detection (OpenVINO) | 200,000–300,000 won     |
| 2 TB disk (SSD or HDD) for recordings                  | About 2 to 4 weeks of event clips for 8 cameras                | 80,000–120,000 won      |
| Small UPS (battery backup)                             | Keeps recording through short power cuts                       | 80,000–120,000 won      |
| 4 to 5 more cameras (Tapo or wired)                    | Door, kiosk and the pricier shelves (see placement)            | 30,000–60,000 won each  |
| Optional: wired Ethernet or PoE cameras for door/kiosk | Wi-Fi cameras drop frames; the two key views should not        | 50,000–100,000 won each |
| Signboards (Korean and English)                        | Required by law where cameras record (see privacy)             | a few thousand won      |
| Small speaker (USB or 3.5 mm) on the mini PC           | Spoken "transfer confirmed" and welcome (shopper track)        | 20,000–50,000 won       |
| Optional: monitor at the door or kiosk                 | Live camera view for shoppers (idea, shopper track)            | 100,000–150,000 won     |

Total for a first version: roughly **400,000–650,000 won** plus cameras (and a monitor if chosen).

Notes:

- **No Coral needed.** Frigate's own hardware guide no longer recommends the Google Coral for new
  installs; an Intel mini PC with OpenVINO is the default (about 15 ms per detection on an N100).
  This replaces the Coral suggestion made on the call.
- Install **Linux** (Debian or Ubuntu) on the mini PC and run Frigate in Docker. Frigate's guide
  says to install Linux first on mini PCs that ship with Windows.
- Do **not** run Frigate on the Bakery PC that hosts haydar.store. A busy video recorder there
  could slow or stop every organization's app.
- The weak shop PC only needs a browser to watch Frigate, if anything.

## Development setup: home demo on a laptop

Decided 2026-12-16 (owner): build and test at home first, with one Tapo camera, the owner's
laptop and home Wi-Fi, before buying anything for the store.

1. Install Docker on the laptop. Frigate officially supports Linux only. On Windows it runs under
   WSL2 with Docker, which is fine for a demo, but passing the Intel GPU through may not work, so
   start with the OpenVINO detector on the **CPU** (`device: CPU`). A laptop with Linux, or the
   mini PC later, can use the GPU.
2. In the Tapo app, turn on the camera's **camera account** (Advanced settings) so the camera
   streams RTSP to Frigate. Keep the login in a local `.env` file only.
3. Run Frigate and Mosquitto with the same Docker Compose file and config shape as phase 0, with
   one camera, and draw one zone (for example a doorway at home).
4. Point store-guard at it and send test alerts to the admin's own phone.

**Expected lag (estimates, measure them in the demo):** the Wi-Fi camera's stream arrives about 1
to 2 seconds behind real time; Intel detection takes tens of milliseconds per frame (Frigate's
guide gives about 15 ms on an N100's GPU; CPU is slower but still well under a second); Frigate
confirms a person over a few frames. So from walking past to an alert on the phone should be
roughly **2 to 5 seconds**. Record the real numbers in a decision file once measured.

**Why the camera's own detection is not used.** Tapo cameras detect people on their own chip, but
the firmware is locked, there is no SDK and the chip is small, so our models cannot run on the
camera. The camera only streams video; all detection runs on the laptop now and the mini PC later.

## Production kit: the same box in every store

For later, for the owner's store and every store Haydar serves. Tapo is fine for the demo.

- **Wired PoE cameras.** One network cable carries power and video: no Wi-Fi dropouts, less lag,
  and nobody can unplug a charger.
- **Open standards only: RTSP and ONVIF.** Any camera that supports both works with Frigate and
  store-guard, so stores are not locked into one brand. Examples from the call: Reolink as a
  cheap start, Dahua or Hikvision for professional ranges. Hanwha Vision (Wisenet), a Korean
  maker, is another ONVIF option worth comparing.
- **One kit per store:** PoE cameras → PoE switch → mini PC running Frigate and store-guard →
  reports to Haydar (alerts and events through the ManOrg API, with the store's device key). The
  same parts list, Compose file and config template everywhere, so a new store is set up quickly.
- **Rough cost per store** (check before buying): PoE cameras about 50,000–150,000 won each, an
  8-port PoE switch about 50,000–100,000 won, plus the mini PC, disk and UPS from the hardware table.

**Brand and security notes.**

- Most low-cost cameras are made in China, Tapo and Reolink included. Hikvision and Dahua are on
  the US FCC's list of equipment barred from new US authorisations, and in 2024 Korea's military
  removed more than 1,300 Chinese-made cameras whose design allowed footage to be sent to a server
  in China. For a shop this is a reason for care, not a ban.
- Whatever the brand: put the cameras on their own network segment (VLAN) with **no internet
  access**, change every default password, keep firmware updated, and turn off the maker's cloud
  and P2P features. Only the mini PC talks to the cameras, and only the mini PC talks to Haydar.

**Rule for the code: camera-agnostic.** store-guard and any ManOrg code never depend on a camera
brand or model. Cameras are just RTSP (and ONVIF) sources named in config, so moving from the Tapo
demo to PoE cameras in production needs a config change only, never a code change.

## Camera placement

1. **Above the kiosk, looking down at the scanner and basket area.** This is the most important
   camera. It shows hands, basket and scanning, but cannot read the screen (phase 3 solves that).
2. **On the door**, looking at people as they leave, so the clip shows what they carry.
3. **Over the pricier shelves** (meat, imported goods, anything often stolen), one each.
4. Wired cameras that already cover the floor can be added to Frigate for recording, with
   detection turned on only where useful.

Turn **sound recording off** on every camera (Tapo app and Frigate). Korean law forbids it for
these cameras (see privacy).

## Phase 0: set up the cameras and Frigate

1. Buy the mini PC, disk and UPS. Install Debian or Ubuntu, Docker and Docker Compose.
2. In the Tapo app, turn on each camera's local **camera account** (Advanced settings) so it
   streams RTSP: `stream1` is full quality (for recording), `stream2` is low resolution (for
   detection). For the wired recorder, find each channel's RTSP address in its manual or with the
   free ONVIF Device Manager.
3. Give every camera a fixed address on the shop router (DHCP reservation). Keep the addresses
   out of the repository.
4. Run Frigate and Mosquitto (MQTT) with Docker Compose. Put credentials in an `.env` file on the
   mini PC only; Frigate reads variables that start with `FRIGATE_` in its config. Shape of the
   config (placeholders only):

   ```yaml
   mqtt:
     host: mosquitto
   detectors:
     ov:
       type: openvino
       device: GPU
   # model: copy the OpenVINO model block from Frigate's "Object detectors" docs for your version
   go2rtc:
     streams:
       kiosk: rtsp://{FRIGATE_CAM_USER}:{FRIGATE_CAM_PASS}@{FRIGATE_KIOSK_HOST}:554/stream1
       kiosk_sub: rtsp://{FRIGATE_CAM_USER}:{FRIGATE_CAM_PASS}@{FRIGATE_KIOSK_HOST}:554/stream2
   cameras:
     kiosk:
       ffmpeg:
         inputs:
           - path: rtsp://127.0.0.1:8554/kiosk
             roles: [record]
           - path: rtsp://127.0.0.1:8554/kiosk_sub
             roles: [detect]
       detect: { width: 640, height: 360, fps: 5 }
       objects:
         track: [person, handbag, backpack, bottle]
       zones:
         kiosk_area:
           coordinates: '...' # draw it in Frigate's UI
       # record: keep event clips 30 days, other footage a few days (syntax depends on version)
   ```

5. Draw **zones** in Frigate's UI: `kiosk_area` (standing at the scanner), `door_inside` and
   `door_out` (the last step before leaving), and one per pricey shelf.
6. Set **retention**: alert and event clips 30 days, continuous footage a few days. Shorter is
   better for privacy; see the open questions.
7. Reach Frigate from outside the shop only through a private network such as Tailscale (free
   for small use). Never open a router port to Frigate or the cameras.
8. Put up the **signboards** before recording starts.

Done when: every camera shows in Frigate, people are detected in each view, zones are drawn,
and a test walk through the shop produces events with the right zones.

## Phase 1: evening review list (no live alerts yet)

Goal: learn how often the rules fire and how often they are wrong, before anything pings a phone.

1. store-guard subscribes to Frigate's MQTT events and stores each person **visit**: entered
   the door, zones visited, time in `kiosk_area`, left through `door_out`, plus the clip link.
2. Scrape the POS website **every hour** instead of every 6 hours. Do not scrape every minute:
   it risks the account being blocked and breaks when the site changes. Keep only sale time,
   items, quantities and total.
3. Each evening, match visits with sales by time: a visit that left through the door with no
   sale in its time window becomes a line in the list.
4. Send the admin one evening message: "Left with items, no sale found", each with time and clip
   link, plus counts (visits, sales, flagged).
5. The admin marks each line **Paid / Missed sale / False alarm / Theft**. store-guard keeps the
   marks to tune the rules.

Done when: two weeks of lists exist, and we know the false-alarm rate per rule.

Limits to say plainly: with several people in the shop at once, time windows mix visits up, so
phase 1 will have false alarms. That is why it is a review list.

## Phase 2: live quiet alerts to the admin's phone

The live rule (agreed on the call): **walked out with stuff, never stood at the kiosk, ping the
admin.** It needs no scraping, because the kiosk camera shows whether someone checked out.

1. A visit counts as **checked out** when a person stayed in `kiosk_area` for at least N seconds
   (start N at 10 and tune it from phase 1).
2. When a person leaves through `door_out` and no one stood at the kiosk during their visit, and
   the visit was long enough to shop (start at 30 seconds), send an alert within a minute.
3. The alert goes to the **admin only**, by Telegram (ManOrg already uses Telegram) or Frigate's
   own push notifications: snapshot, 10-second clip link, time, which rule fired, and buttons
   Paid / False alarm / Look later.
4. The hourly POS scrape is the **double check**: when a sale appears for that time later, the
   alert is marked "paid after all" on its own and the admin sees that.
5. Quiet hours and limits: at most one alert per visit, group bursts, and pause alerts when the
   admin says staff are in the shop (cleaning, restocking).

Done when: alerts arrive within a minute of the person leaving, and the false-alarm rate from
phase 1 is low enough for the owner to keep alerts on.

## Phase 3: read the POS screen and match it with the kiosk camera

The owner's idea (2026-12-16): the kiosk camera cannot read the screen, but the POS runs on
Windows, so read the screen itself. This gives the cart and total the moment they appear, in
real time, without the website.

1. **First check for something better than the screen.** Look on the POS Windows machine for a
   local log, a local database, an export folder or the receipt printer queue. If the POS writes
   sales there, read that instead: it is exact, where screen text is a guess.
2. Otherwise, a tiny **capture program** on the POS machine (Python with `mss`, or a small .NET
   app) takes a screenshot of the cart area every 1 to 2 seconds, only while the screen changes,
   and sends it over the shop network to the mini PC with a shared token. It shows nothing to the
   customer and starts with Windows.
3. On the mini PC, **PaddleOCR** (Apache 2.0, reads Korean) turns each image into item names,
   prices, total and the screen's state (cart, paying, paid, cancelled), with the time.
4. **Privacy by design:** crop to the cart list and total before sending; black out any area where
   a card number, phone number or name could appear, even if the owner says the screen never shows
   them today; keep only the text, time and screen state, and delete each image after reading it.
5. store-guard matches, per visit:
   - the kiosk camera's hands and basket activity in `kiosk_area` (optionally a pose model, YOLO
     pose or MediaPipe, to count scan movements),
   - the screen text: items added, payment finished or not,
   - the door camera: the person leaving.
6. New rules this allows (each one a flag for review, never an automatic accusation):
   - Stood at the kiosk but payment never finished, then left.
   - Payment finished, but far fewer items scanned than scan movements seen (later, after tuning).
   - Cart cancelled at the kiosk, then left with items.
7. The hourly scrape stays as the final record; the screen text is the fast signal.

Done when: for a test week, every real sale shows up from the screen within a few seconds, and
the mismatch rules are tuned on reviewed clips.

## Shopper track: "transfer confirmed" out loud, and visible monitoring

The owner's idea (2026-12-16): shoppers should feel that the store sees them and reacts in real
time. The main feature uses what ManOrg already has: when a shopper pays by bank transfer in the
HayPay client app, the store's deposit alert confirms it, and the store speaker says so out loud,
so the shopper does not have to upload a screenshot. This track does not need the cameras and can
be built before, after or alongside phases 1 to 3.

**What exists today.** Bank SMS auto-confirm (decisions of 2026-12-11 in `docs/DECISIONS.md`,
code in `apps/api/src/checkout/bank-sms.*`): the store forwards its bank's deposit message to a
private ManOrg webhook, and a waiting transfer is approved only when the amount and the sender
name match exactly one waiting payment. Anything else stays for a person; a message never rejects
a transfer. The client app still requires a transfer screenshot before **I have sent it**
(CL-14 in `docs/client/MANUAL.md`). How a store's alert is set up, which bank it uses, its
account and its secrets never go in this repository.

### Steps

1. **Make the screenshot optional when auto-confirm is on** (changes CL-14; owner decides). The
   shopper taps **I have sent it** with the sender name only. The purchase waits for the deposit
   alert for a few minutes (start at 3). If a matching deposit arrives, it is paid at once and the
   QR pass shows. If none arrives in time, the app asks for the screenshot as today, and the
   purchase stays for staff.
2. **Match the deposit to the open payment.** Use the existing matcher: same amount, the
   shopper's sender name, inside the time window, and only one candidate.
   - **Two waiting payments with the same amount close together:** the sender name tells them
     apart. If the names also match both (or the bank cut the name too short), approve neither:
     both stay for a person, both shoppers are asked for a screenshot, and the speaker says
     nothing.
   - **No match** (wrong amount, a different name, a late transfer): nothing is approved and
     nothing is announced; after the wait the app asks for the screenshot.
   - Optional, for the owner to decide: make amounts unique for a few minutes (for example ask
     for 12,003 won instead of 12,000) so two shoppers never send the same amount. It changes the
     price slightly, so it needs his yes.
3. **Announce it in the store.** When a client purchase or coupon order becomes paid through the
   deposit alert (or by staff approval), ManOrg sends a "payment confirmed" event for that store.
   store-guard on the mini PC receives it over an outbound connection with its own device key (no
   open port at the shop) and plays the announcement on the store speaker within a few seconds.
4. **Speak the shopper's language.** Use the language the shopper chose in the client app
   (English, Korean, Uzbek or Russian). Fixed sentences are recorded once per language (a
   person's voice or generated once) and only the short name is spoken by a free offline
   text-to-speech engine. Candidates: MeloTTS (MIT, has Korean and English) and Piper (MIT, has
   Russian); check Uzbek voices, and fall back to Russian or Korean if none sounds right. Test how
   each engine says Uzbek and Korean names before going live.
5. **Never say more than needed.** Other shoppers hear it. Say "Thank you, your transfer is
   confirmed" plus, at most, the first name or a shortened form. Never the full name, the
   amount, the bank or what was bought. Recommended default: no name, and the shopper can turn
   on "say my name when my payment is confirmed" in the client app (an opt-in, which also keeps
   it clearly lawful). Owner decides (open questions).
6. **Quiet rules.** Volume set by the admin, no announcements during set quiet hours, one
   announcement per payment, and a pause switch for the admin.
7. Later, with phase 3, the same speaker can thank people who pay at the kiosk itself when the
   POS screen shows "paid", with no name.

Done when: a test transfer from a phone is confirmed and announced in the store within about 10
seconds, two same-amount test transfers are left for a person without an announcement, and no
announcement ever includes an amount or a full name.

### Optional deterrence ideas (not decided)

Cheap ways to make monitoring visible. Each is an **idea** until the owner chooses it.

- **Live view screen** at the door or above the kiosk, showing a camera view (Frigate's
  combined view in a full-screen browser on the mini PC's second output). Shops use this widely.
  It must never show the kiosk screen or anything a shopper types.
- **Spoken welcome** when the door camera sees someone come in ("Welcome to the store"), once per
  visit, no name and no face recognition, with quiet hours.
- A small "this store is monitored by AI cameras" line on the signboard required by law.
- Never use these to shame anyone: no spoken warnings aimed at a person, no "we saw you" messages.

## False alarms and how we handle them

- Every alert is a question to a person, never a verdict. No automatic messages to customers.
- The admin's answers (Paid / False alarm / Theft) are stored; each rule's false-alarm rate is
  shown weekly. A rule above the agreed rate goes back to the review list.
- Common causes to expect: several people at once, staff restocking, a customer paying by phone
  outside the kiosk, a person standing in `door_out` without leaving, Wi-Fi camera drop-outs.
- When the admin confirms a missed payment, the kind next step is a message or the **Pay later**
  link from the roadmap, not a confrontation.
- Do not train on, or keep, clips of customers longer than the retention period.

## Privacy and the law (Korea)

This is not legal advice; check current rules with the Personal Information Protection
Commission (PIPC) guidance before going live.

- Personal Information Protection Act, **Article 25**: cameras in places open to the public are
  allowed for crime prevention, but the shop must post a **signboard** that people can easily see,
  stating the purpose, where the cameras are, what they film and when, and who manages them with
  a contact. Cameras must not be turned to other purposes or other spots, and **sound recording
  is not allowed**.
- **No face recognition.** Leave Frigate's face recognition and licence-plate features off.
  Identifying people by their face is biometric data and needs separate consent.
- **No card data, phone numbers or names** from the POS screen (phase 3 rules above).
- **Spoken announcements** never include an amount, a full name, the bank or the items; a name
  only as the shopper's first name or a short form, and only if the owner keeps it (see the
  shopper track).
- **Short retention**: clips deleted after the agreed days; alert history keeps only time, rule,
  the admin's answer and the clip link until the clip expires.
- Only the admin (and people the owner names) can see clips and alerts.
- Footage goes to the police only when they ask through proper process, or the owner decides to
  report a crime.

## Licences

- Frigate: MIT. go2rtc: MIT. PaddleOCR: Apache 2.0. MediaPipe: Apache 2.0. OpenCV: Apache 2.0.
- **Ultralytics YOLO (v8 and later) is AGPL-3.0.** Fine for the owner's own store, but shipping it
  inside paid ManOrg features needs either an Ultralytics licence or a model with a permissive
  licence. Decide before phase 4.

## Later: how this connects to ManOrg

This is the **Loss prevention** premium idea in [`roadmap.md`](roadmap.md). Not built until the
owner asks.

- **Alerts in the store app:** store-guard posts each flagged visit to the ManOrg API as a
  loss-prevention event for that organization (time, camera, rule, clip link, status). A new
  table needs `organization_id`, row-level security and isolation tests, additive migrations,
  OpenAPI entries and audit rows for every review (CLAUDE.md rules).
- **Review screen:** the same Paid / Missed / False alarm / Theft buttons, a weekly summary, and
  the false-alarm rate per rule.
- **POS sales in ManOrg:** the screen reader and the scraper can feed the "Kiosk data without an
  API" idea in the roadmap, so profit reports include kiosk sales.
- **Payment confirmed events:** the shopper track adds a per-store "payment confirmed" event that
  the store's device (with its own device key, as planned for the exit camera in C7 of
  `docs/client/MANUAL.md`) reads, and a client-app setting for saying the shopper's name.
- **Pay later:** a confirmed missed payment can send the customer the Pay later link, if they are
  a known client.
- **AI assistant:** read-only MCP tools such as `list_loss_events`, with the same permission
  checks; no delete tools.
- **Premium:** other unmanned stores get the same setup (hardware list, Frigate config template,
  store-guard) with alerts in their own store app.

## Open questions for the owner

1. Which messenger for alerts: Telegram to the admin, the ManOrg store app, or both?
2. Who besides the admin gets alerts and can watch clips?
3. Retention: 30 days for flagged clips and 7 days for other footage, or shorter?
4. Which shelves count as pricey enough for their own camera?
5. Can the POS provider's Windows machine run an extra small program, and does it keep a local
   log, database or printer queue we could read instead of the screen?
6. Does the POS provider's terms of use allow hourly scraping of the sales website?
7. Phase 2 starting numbers: 10 seconds at the kiosk to count as checked out, 30 seconds in the
   shop to count as shopping. Change them?
8. Is there ever staff or the owner in the shop during opening hours, and how should alerts pause
   then?
9. Buy wired cameras for the door and kiosk, or keep Tapo Wi-Fi there?
10. Should a confirmed theft lead to a report to the police, a message, or only a record?
11. Transfer announcements: say no name, the first name only, or a short form? Name off by
    default with an opt-in in the client app (recommended), or on for everyone?
12. Can a shopper pay by transfer without a screenshot when the store has auto-confirm on, and
    how many minutes should the app wait for the deposit before asking for one?
13. Make transfer amounts unique for a few minutes (for example 12,003 won) to avoid two equal
    payments, or keep exact prices and leave rare clashes for staff?
14. Which deterrence ideas to try first: live view screen, spoken welcome, both or neither?
15. Which PoE camera brand for production, and when to move the owner's store from Tapo to PoE?
