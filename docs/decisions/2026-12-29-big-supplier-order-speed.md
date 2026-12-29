# A supplier with hundreds of items opens its Order page at once (owner, 2026-12-29)

**Decision.** Issue 165. The Order page and the Manual supplier page draw long lists in parts: 40
order cards or 30 item rows, then the next part as the person nears the end, or by Show more. Search,
the scanner, the total, the truck draft, Edit and Repeat last order still cover every item. The Order
page shows its search field at once while the items load. On the supplier page a list of more than 30
items gets a search field, and its archived items wait behind Show archived; a shorter list looks as
it did. Both lists show the picture's small copy (`thumbnailUrl`, new next to `imageUrl`), or the
original when there is no copy yet. Picture links are made after the database transaction ends, and a
missing small copy is remembered for 10 minutes. The job that makes small copies for older pictures
(`product-thumbs:backfill`) now covers photos on Manual suppliers' items, and reads one organization
at a time: row-level security hid every row from it, so it found 0 photos (issue 69, part 2).

**Why.** The owner's Order page for Global Service (556 items, 183 of them archived) was slow or never
opened on an iPhone: every row was drawn with its full-size photo.

**Where.** `components/show-more.tsx`, `suppliers/own/[id]/page.tsx`,
`suppliers/own/[id]/order/page.tsx`, `custom-suppliers.service.ts`, `storage.service.ts`,
`product-thumb-backfill.ts`.
