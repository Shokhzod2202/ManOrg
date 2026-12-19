# HayPay scanner takes a code only after two matching reads (owner, 2026-12-19)

**Decision.** HayPay's Scan tab takes a barcode only once the camera has read the same code twice
in a row (within a second), for every kind of code. This replaces the 2026-12-10 shortcut that took
a shop barcode (EAN-13, EAN-8, UPC-A) after one read when its check digit was right. The store
app's scanner already worked this way and is unchanged.

**Why.** The owner scanned a pack whose barcode starts 4870…; a blurry frame was read as
9150491941670, the shopper saw "Barcode 9150491941670 is not in this store's list", and after a
few tries the right code was read. A wrong number passes the check digit about one time in ten,
so the check digit alone is not enough. Two agreeing reads almost never come from a misread, and
the second read costs about 0.04 s at HayPay's read rate.

**Where.** `apps/client-web/src/components/scanner.tsx` (Camera loop),
`apps/client-web/src/lib/barcode.ts` (`confirmed`; `trustedAtOnce` removed),
`apps/client-web/src/lib/barcode.test.ts`.
