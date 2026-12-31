# A store's shifts in the HAYDAR SYSTEMS phone app (owner, 2026-12-30)

**Decision.** The app draws Shifts and hours itself, with the website's rules.

- Staff and Managers have their shift card on top, the calendar, "Ask for a correction" and their own hours. "Forgot to end shift?" opens the form with the day and the start filled in.
- Admins decide corrections, and tap a person's day to correct, add or take back a punch. Admins and Managers plan the week. Hourly pay is for owners only.
- On the phone, a day is a list of people in words. A week or a month is a grid of equal cells; a tap opens that day. It opens on the view the person usually picks, as on the website.
- A time is typed with numbers or picked on the phone's clock.
- Starting, pausing, ending and every correction need a connection. The calendar and the hours show the last copy without one.
- Hours are written in the person's language, on the website too ("8 ч 04", "8시간 04분").

**Why.** The owner approved the native app plan: shifts inside the app.

**Where.** `apps/systems/src/pages/shifts.tsx`, `apps/systems/src/parts/shifts/`; dates, marks and types shared with the website in `apps/market-web/src/lib/shift-rules.ts`.
