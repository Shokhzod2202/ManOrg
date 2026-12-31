# store-guard: base version for the unmanned store (owner, 2026-12-31)

**Decision.** The owner asked for "the base version of systems that we planned in the future
development plans". This is phases 1 and 2 of the
[security plan](../unmanned-store-security-plan.md), as a small program outside the apps. Nothing is
installed or running.

Defaults used until the owner answers the plan's open questions:

- Notes go to the admin's own Telegram chat, through a bot made only for this (questions 1 and 2).
- Clips and notes are kept 30 days (question 3).
- 10 seconds at the kiosk counts as checking out, and 30 seconds inside as shopping (question 7).
- `/pause` stops live notes while staff are in the shop (question 8).
- Live notes are off. The evening list comes first, as the plan says.
- Confirmed theft is only recorded (question 10).

Sales come from CSV files the owner's own download saves. store-guard does not visit the POS website,
because whether its terms allow that is still open (question 6). Only the time and the total are kept.

A visit pairs "somebody came in" with "somebody went out" in order. No camera view is matched to a
person, no face is recognised and no sound is recorded.

**Why.** The plan: "a person always watches the clip and decides." A wrong note about a customer is
worse than a missed one, so a visit whose start was not seen never causes a live note, a crowded visit
says it may be mixed up, and an evening without sales points at nobody.

**Where.** `tools/store-guard/` (its README has the setup steps), run by CI in
`.github/workflows/ci.yml`. Phase 3 (reading the POS screen), the speaker and the ManOrg review
screen are not built.
