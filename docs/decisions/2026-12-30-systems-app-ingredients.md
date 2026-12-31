# The phone app's ingredients (owner, 2026-12-30)

**Decision.** The Haydar Systems app draws Ingredients for a producer, with everything the website's page does.

- Anyone asks for packs, with a note; asked before and not bought yet, the same button changes that order.
- Admins add and edit an ingredient (places, pack, thrown away, price, order day, who orders it) and rename, recolour or delete the places. A new price applies from now on.
- A place shows its colour as a dot next to its name, so the name stays readable in all four looks. The phone offers the nine ready colours; any other colour is picked on the website.

**Why.** The approved plan promises a producer "Today, orders due next, deliveries, shifts, output, photo tasks and ingredients" in the app.

**Where.** `apps/systems/src/pages/ingredients.tsx`, `parts/making/ingredient-editor.tsx`, `places.tsx`; the list and form rules are shared with the website in `apps/web/src/lib/ingredient-list.ts` and `ingredient-form.ts`.
