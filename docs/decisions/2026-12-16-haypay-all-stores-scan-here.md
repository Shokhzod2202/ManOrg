# HayPay: every store on the map, Scan finds the store you are in (owner, 2026-12-16)

**Decision.**

- **Every store on the map.** HayPay's Stores map shows every store that saved a location, not only the stores the customer joined. Every customer sees them, and there is no switch to hide a store.
  - Joined stores keep their pin and open the store.
  - Other HayPay stores get a smaller white pin with a green ring.
  - Stores that don't use HayPay yet get a grey pin.
  - Tapping a pin for a store the customer hasn't joined opens a short card. It says either "Uses HayPay — go inside and tap Scan" or "Doesn't use HayPay yet".
- **Scan finds the store you are in.** Opening Scan reads the phone's location once (never in the background) and sends it to `POST /client/here`. The nearest store within **100 m** of its pin is the store the customer is in.
  - If that store uses HayPay, the customer is connected to it automatically, with no join link: being there is the proof. Scan switches to that store.
  - If that store doesn't use HayPay yet, Scan says so, and nothing is connected.
- **What "uses HayPay" means.** The store has an active client join link, which is the same test guest mode uses.
- **Store setting: "Let clients scan outside the store"** (Checkout → Setup, `checkout_settings.scan_anywhere`).
  - It is **off by default**. Off, a scan (barcode lookup, the scan catalog, or adding by barcode) needs the customer to have been found inside that store in the last **2 hours**. Otherwise the API answers 403 `SCAN_IN_STORE`.
  - Adding a product from the store page is not a scan and is not limited.
  - Changing the switch is audited as `checkout_settings.update`.
- **Records.** An automatic connection writes a `store_client.join` audit row with `source: "location"` and the distance in metres. `store_clients.source` is stored as `qr` (the in-store way of joining) because its CHECK allows only link and qr, and widening it would mean dropping a constraint.
- **Migration** `20270209100000_haypay_scan_here` is additive. It adds `store_clients.here_at` and `checkout_settings.scan_anywhere` (default false).

**Why.** The owner wants customers to see all stores and, at a store, to scan its products after HayPay checks where they are. A store that doesn't use HayPay yet can't be scanned. Each store's admin decides whether customers may scan outside the store.

**Where.**

- `apps/api/src/client/client.{service,controller,schemas}.ts` (`map`, `here`, `assertCanScan`)
- `apps/api/src/checkout/{checkout.service,checkout.schemas,core}.ts`
- `apps/api/prisma/migrations/20270209100000_haypay_scan_here`
- `apps/api/test/api/haypay-here.test.ts`
- `apps/client-web/src/{app/app/stores/page.tsx,app/app/scan/page.tsx,components/stores-map.tsx,lib/here.ts}`
- `apps/market-web/src/app/app/checkout/page.tsx`
- `packages/contracts/openapi.yaml`
