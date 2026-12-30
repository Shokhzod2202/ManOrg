# Shelf locations, for shops that turn them on (owner, 2026-12-30)

**Decision.** The base version of "Shelf locations" on the roadmap.

- A store's menu has **Shelves**. It is off until an admin (or Manager) turns it on. Turning it off
  keeps what was recorded.
- **Labels** prints labels with a QR code: a letter for each rack and a number for each of its shelves
  (A1, A2, B1).
- **Put on shelf**: scan the label, then the products on it. Each product is saved at once, with Undo.
  Scanning the next label goes on to that shelf. A shelf can also be picked or typed.
- **Where is it?** finds a product's shelf by name, code or barcode, and lists what has no shelf yet.
- A product is on one shelf: putting it on another one moves it. Every move is in the audit log.
- Staff can do all of this except turning it on or off. Stores only for now.
- The owner's assistant has `shelves` and `put_on_shelf`, and the page has a ready prompt for recording
  the shelves from a list or photos.

**Why.** The roadmap: "shops will only record it if it is quick". It feeds the Store AI for shoppers,
which may say where something is only when the shop records it.

**Where.** `apps/api/src/market/shelves.service.ts`, `/market/shelves`, `organizations.shelves_on`,
`products.shelf`, `apps/market-web/src/components/shelves.tsx`, screenshots in `docs/shelves/`.
