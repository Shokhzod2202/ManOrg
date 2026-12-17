# Store app finds a barcode in any written form (owner, 2026-12-17)

**Decision.** In the store app, a shop barcode is found under its other written forms, as HayPay already does (2026-12-12):

- UPC-A with or without a 0 in front (a US label 053800325002 is read by the phone as 0053800325002)
- UPC-E, the short form of a UPC-A code
- the same code padded to 14 digits

This applies to Scan (`GET /market/barcodes/{code}`), Stock search by barcode, and a stock-out or sales import by barcode. The code as read wins when both forms are saved. Own codes (such as POS item code 0007) still match exactly, and scale labels keep their own rule.

**Why.** The owner scanned Lindsay Olives on Scan and got "No item has barcode 0053800325002", while the item is saved as 053800325002, as on the POS. The 2026-12-12 fix covered HayPay and the unknown-barcode report, but not the store app's own lookups.

**Where.**

- `apps/api/src/market/catalog.service.ts` (`lookupBarcode`)
- `apps/api/src/market/inventory.service.ts` (stock search, stock-out by barcode)
- `apps/api/src/market/gtin.ts` (`barcodeForms`, unchanged)
- `apps/api/test/api/market/barcode-forms.test.ts`
