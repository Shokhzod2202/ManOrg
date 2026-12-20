# Barcode scanning: no more wrong numbers from blurry reads (owner, 2026-12-19)

**Decision.**

1. HayPay takes a code only after the camera reads the same code twice in a row, for every kind
   (as the store app already did). This replaces the 2026-12-10 shortcut that took a shop barcode
   on one read when its check digit was right.
2. A code the store does not have is held while the camera keeps reading. HayPay holds it
   1.2 s (no beep, no basket error, no report to the store's admins); if the real item's code comes
   in, that is taken and the wrong one is forgotten. The store app's Scan tab waits 1.2 s before
   "No item has barcode …", and that card now asks to check the number against the digits printed
   under the bars before adding a product. Weighed items' price labels and QR codes are not held.
3. zxing needs at least 3 agreeing scan lines across the bars (its default is 2).
4. The camera asks for Full HD (1920×1080) and reads the scan frame at up to 960 px (the whole
   picture at up to 1280 px) instead of 640–720 px, so thin bars keep several pixels.
5. More shop barcode kinds are read, as shop scanners do: ITF-14 (cartons), GS1 DataBar and
   DataBar Expanded (fresh food) and DataMatrix. GS1 codes are looked up by their GTIN, so a
   DataBar or ITF-14 carrying 04870259190052 finds the product with barcode 4870259190052. Code 39
   and Codabar stay off: they misread easily and are rare on goods.

**Why.** The owner scanned a pack with barcode 4870259190052 and was told several times that
9150491941670 is not in the store's list. 9150491941670 is that barcode's bars read backwards: the
two patterns differ in only 10 of 95 bar positions, each a bar blur made a little thicker or
thinner, and the wrong number passes the check digit. Because the same blurry frame gives the
same wrong number, two matching reads alone do not stop it. On 3,000 generated test pictures (blur,
shake, tilt, glare, JPEG) the old settings took a wrong number about once per 90 good reads, always
with the right half right and the left half wrong; 3 agreeing lines halved that. A misread almost
never lands on another product the store has, so holding unknown codes removes what is left for
shoppers. Reading costs stay small: about 0.2 ms more per frame for the extra kinds.

**Where.** `apps/client-web/src/lib/barcode.ts` (`settle`, `weigh`, `stale`),
`apps/client-web/src/lib/scan-formats.ts`, `apps/client-web/src/lib/scan-worker.ts`,
`apps/client-web/src/components/scanner.tsx`, `apps/client-web/src/lib/scan-catalog.ts`
(`knownCode`), `apps/client-web/src/app/app/scan/page.tsx`; the same reader changes in
`apps/market-web/src/lib/barcode.ts`, `scan-formats.ts`, `scan-worker.ts`,
`components/scanner.tsx`, and the hold in `apps/market-web/src/app/app/scan/page.tsx`. Tests in
both `barcode.test.ts`, `apps/client-web/src/lib/scan-catalog.known.test.ts` and
`apps/market-web/e2e/scan-misread.pw.ts`.
