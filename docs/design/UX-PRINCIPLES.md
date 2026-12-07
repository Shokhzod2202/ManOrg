# UX principles: design rules for every screen

Decided 2026-12-07 (owner): these rules apply to every screen in the Bakery app (`apps/web`), the
store app (`apps/market-web`) and the phone apps. Source: the owner's notes on the video "The UX
Psychology Behind Apps People Can't Stop Using" (uxpeak). The core idea: design for how people
actually decide, not only for how a screen looks. Make the next step feel **obvious** and
**worth it**, with as little friction as possible.

Every principle is used **honestly**: to help people do what they came to do, never to trick
them. The limits under each rule are as binding as the rule itself, and the non-negotiable rules
in `CLAUDE.md` always win (server time, audit, permissions, additive migrations).

## 1. Smart defaults

Too many empty choices cause decision fatigue. Pre-fill each field with the choice most people
make, so the form starts as a recommendation the person only has to confirm.

- Pre-select instead of asking: the next delivery day instead of an empty date, the usual
  quantity instead of 0, the person's own store or bakery when they have one.
- Offer the common answers as one-tap chips (popular times, last order's quantities) with
  "View all" for the rest, instead of an empty dropdown.
- Use steppers (− 2 +) for small counts, and segmented choices or cards for 2 to 4 options.
- The main button says what will happen and stays enabled once the defaults make a valid
  request (e.g. "Order 12 items for Tue 9 Dec", not a grey "Submit").

Limits: a default never decides something on the person's behalf that they did not see (it is
always visible and changeable before saving). Never default money in someone's disfavour, never
pre-tick consent, and never fill in times the server must set (punches use server time only).

## 2. Goal gradient effect

People push harder to finish when they can see they have already made progress. Show progress,
and count the steps already done.

- Multi-step setup (sign-up, new store, new distributor, onboarding checklists) shows named steps
  with the ones already done ticked: an account just created is step 1 done, not 0%.
- Show what is left in concrete terms ("2 of 5 done: add products, set delivery days").
- Long lists of work (today's orders, deliveries to approve, tasks) show a count and a progress
  bar towards done.

Limits: progress is always real. Never inflate a percentage or add fake steps.

## 3. Reciprocity: value first

Give something useful before asking for something (an account, a payment, a permission).

- Let people see the value before signing up: a join link shows the seller, its products and
  terms first; the landing page shows real screens; a wall screen works without an account.
- Ask for permissions (camera, notifications, location) at the moment they are needed, after
  explaining what the person gets, never on first open.
- Ask for sign-up at the point where saving their work is the obvious next step ("Save my order
  list", "Send my request").

Limits: what is shown before sign-up is real and complete enough to be useful; no fake previews
or blurred "unlock" teasers. Organization data shown publicly is only what the organization
chose to show.

## 4. IKEA effect

People value what they helped build. Let them shape their space early.

- Let a new organization choose things that make the app theirs during setup: logo and colours
  (themes), delivery days, price tiers, product order, their first order list.
- Keep what someone set up visible and reusable (saved order lists, recipe cards, their own
  layout choices).

Limits: setup stays optional and short. Nothing someone built is lost because they skipped a
step or have not signed up yet; it is kept and handed over when they do.

## 5. Loss aversion

The pain of losing something weighs more than the pleasure of gaining the same thing. When a
real loss is coming, say what will be lost and how to keep it.

- Frame a warning around what is at stake: "3 deliveries are not recorded until you approve
  them" rather than "Approve deliveries"; "Unsaved order: 12 items" rather than "Leave page?".
- Name the items, the amount and the deadline, from real data.
- Put the action that protects the person first; the way out stays visible and plain.

Limits: only true, current facts. No invented deadlines, countdowns or scarcity, no shaming
"No, I'll risk it" wording, and never on staff wellbeing, pay or punches. Destructive actions keep
their confirm, undo window and audit entry.

## 6. Contrast effect

People judge a number against what they saw just before it. Put the right reference next to a
price or a cost so it can be judged fairly.

- Show a tier price next to the base price it comes from ("₩18,000 · base ₩20,000, VIP 10%").
- Show today's figure next to the usual one (this week vs last week, ordered vs delivered).
- On a choice of plans or options, list them in an order that makes the difference clear.

Limits: every reference figure is real (the actual base price, the actual past figure). Never an
invented "was" price or a decoy option made only to push another one. Money follows F-001:
delivered quantities and prices fixed on the delivery day.

## Checklist for a new or changed screen

Before a screen is done, check:

1. **Defaults:** does every field start with the most likely answer, visible and changeable?
2. **Progress:** if it has several steps or a list of work, can people see how far they are?
3. **Value first:** does it show what the person gets before it asks for anything?
4. **Ownership:** can people shape it, and is what they build kept?
5. **Stakes:** if something can be lost, does the screen say exactly what, truthfully?
6. **Reference:** do numbers and prices have a fair comparison next to them?
7. **Honesty:** would the person agree, after the fact, that the screen helped them? If not,
   change it.

These rules sit beside the visual rules in [README.md](README.md) and the store design in
[../store/DESIGN.md](../store/DESIGN.md).
