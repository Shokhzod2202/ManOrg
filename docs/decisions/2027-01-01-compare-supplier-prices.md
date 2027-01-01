# A store compares its own suppliers' prices (owner, 2027-01-01)

**Decision.** When two or more of a store's suppliers sell the same product, the store sees their
prices side by side.

- While ordering, an item that another of its suppliers sells for less has a short line under its
  price: "Cheaper at {supplier}: {price}". A tap shows every supplier's price for it, and a tap on a
  supplier opens its order page with the item found.
- Suppliers → **Compare prices** lists all such products, the ones the store pays most extra for
  first (against where it ordered last in 90 days). It shows with two suppliers or more.
- Prices are compared per piece, because one supplier sells by the box and another by the piece.
- Products match by barcode, or by the match the store itself chose.
- The store sees only prices it could already see: its approved suppliers' catalogs at its own
  price (its tier, a fixed price, a sale) and its own Manual suppliers' lists. Hidden and
  unavailable products are left out. No supplier sees another's price, nor that it was compared.
- For people who may place orders. Nothing is ordered or changed by it, and ordering works as
  before if the comparison cannot be loaded.

**Why.** The roadmap asked to agree first how this is shown, because each distributor's prices are
its own business data. The owner said yes on 2027-01-01.

**Where.** `apps/api/src/market/price-comparison.ts`,
`apps/api/src/market/price-comparison.service.ts`, `compare_supplier_prices` in
`apps/api/src/mcp/tools.ts`, `apps/market-web/src/components/price-comparison.tsx`,
`apps/market-web/src/app/app/distributors/prices/page.tsx`
