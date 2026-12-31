# The phone app's Output for employees (owner, 2026-12-30)

**Decision.** The Haydar Systems app draws Output and Output history for a producer's employees.

- As on the website, the boxes are for what was made since the last save and are added to the saved numbers; "Correct saved numbers" changes the saved ones. Tasks due today, a teammate's question and the teams are on the same page. Coming from End shift, one press saves the output and ends the shift.
- What was typed stays on the phone until it is saved, also when the app is closed. Saving needs a connection.
- When the answer to a save is lost, the app compares with the server before it adds anything, so the same pieces are never counted twice.
- Admins still open Output on the website; their pages follow.

**Why.** The approved plan lists "output" among the producer's pages, and says that "the tab bar, colours and button places match what your people use today".

**Where.** `apps/systems/src/pages/output.tsx`, `parts/making/my-output.tsx`, `output-days.tsx`, `teams.tsx`; the counting is shared with the website in `apps/web/src/lib/my-output.ts` and `output-days.ts`.
