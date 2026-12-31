# The phone app's Tasks for a producer (owner, 2026-12-30)

**Decision.** Tasks in the Haydar Systems app does everything the producer's website page does. A store's Tasks stays as it was.

- Employees log voluntary work: what was done, then a photo from the camera. Without the photo the task stays under Open, to be finished or removed.
- Admins edit an open task, and make, edit, pause and end repeating tasks. Ending one asks first.
- Done tasks come a day at a time; the arrows go to the nearest day that has any. Reactions and comments are under each done task.
- A message about a task opens the page at that task.

**Why.** The approved plan promises a producer "Today, orders due next, deliveries, shifts, output, photo tasks and ingredients" in the app.

**Where.** `apps/systems/src/pages/tasks.tsx`, `parts/tasks/`; the form and repeat rules are shared with the website in `apps/web/src/lib/task-rules.ts`.
