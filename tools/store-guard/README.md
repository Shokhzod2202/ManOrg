# store-guard

Tells the admin of an unmanned store about visits that seem to have ended without a payment. It
works with [Frigate](https://frigate.video), which watches the cameras.

**It asks, it never accuses.** Each note goes to the admin only, with the clip, and a person
decides. Nobody's face is recognised, no sound is recorded, and customers see and hear nothing.

This is the base version of phases 1 and 2 of
[the security plan](../../docs/unmanned-store-security-plan.md). It has been tested with pretend
events, never with a real camera or a real store.

## What it does

1. **Visits.** Somebody comes in at the door, somebody goes out. People who leave together count as
   one visit.
2. **Evening list (on).** At 21:30 it compares the day's visits with the sales file and sends the
   visits with no sale found. You answer Paid, Missed sale, False alarm, Theft or Look later.
3. **Live notes (off).** A note within half a minute when someone who was inside for 30 seconds or
   more leaves and nobody stood at the kiosk for 10 seconds. If a sale turns up later, the note
   changes to "Paid after all".
4. **How often it is wrong.** The evening list says how many of your answers in the last 30 days
   were false alarms, for each rule.

With several people inside, the cameras cannot say who paid, so those notes say "this may be mixed
up". Without a sales file it says so and points at nobody.

## Set up

On the store's mini PC, or a laptop at home for the first try. Not on the PC that hosts haydar.store.

1. Put up the signboards first. Korean law requires them where cameras record.
2. Install Docker. In this folder:

   ```sh
   cp cameras.env.example cameras.env
   cp guard.env.example guard.env
   cp frigate/config/config.example.yml frigate/config/config.yml
   mkdir -p sales
   ```

3. Fill in the camera login and addresses in `cameras.env`.
4. Make a new bot with @BotFather for this only, write to it once, and put its token and your chat
   number in `guard.env`. Do not use the Haydar store bot: two programs cannot listen to one bot.
5. In `config.yml`, add the OpenVINO model block from Frigate's documentation.
6. `docker compose up -d`, then open `https://localhost:8971` and draw the zones: `door_inside`,
   `door_out` and `kiosk_area`. The first password is in `docker compose logs frigate`.
7. Have your sales download save its CSV files into `sales/`. The first line needs a time column
   (`time`, `판매일시`, `결제일시`…) and a total column (`total`, `합계`, `결제금액`…). Only the time
   and the total are read.
8. To open clips on your phone, use a private network such as Tailscale and set
   `STORE_GUARD_FRIGATE_URL`. Never open a router port.

Read the evening lists for two weeks before you set `STORE_GUARD_LIVE_ALERTS=on`.

## In the chat

- `/list`: the last 24 hours now
- `/pause 60`: no live notes for 60 minutes, while staff are in the shop
- `/resume`

## What it keeps

Times, the rule, your answer and the clip's number, for 30 days. No picture and no name. Frigate
keeps the clips, also for 30 days. Notes already in your Telegram chat stay there until you delete
them.

## Test

`python3 -m unittest discover -s tests -t .` It needs nothing but Python 3.12 or newer.
