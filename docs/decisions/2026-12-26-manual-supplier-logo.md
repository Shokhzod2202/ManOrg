# A logo for Manual suppliers (owner, 2026-12-26)

**Decision.** A store can give each of its Manual suppliers a logo: on the supplier's page, Edit
details has Upload logo, Change logo and Remove logo. The logo shows round beside the name on that
page, in the Suppliers list and under Find suppliers, in the same cutout as connected suppliers'
logos. Without one, the shop icon stays. The picture is a JPEG, PNG or WebP up to 5 MB, checked by
its content and kept as a 256 px square copy. It saves at once, apart from the Save button of the
form. Old files are kept. Same right as editing the supplier (`market.customSuppliers.manage`);
each change is audited as `custom_supplier.logo`.

A public supplier's logo shows in other stores' search and comes along when they add a copy. When a
connected supplier is turned into a Manual one, its logo comes along too.

**Why.** The owner asked: "Enable setting logo for Manual Suppliers from their page. And show that
logo in Suppliers page." Connected suppliers' logos showed there already; every Manual supplier had
the same icon.

**Where.** Migration `20270225130000_manual_supplier_logo` (adds an empty `logo_key` to
`custom_suppliers`). `POST` and `DELETE /market/custom-suppliers/{id}/logo`.
`apps/api/src/storage/logo-image.ts` (shared with the organization's own logo),
`custom-suppliers.service.ts`, `public-suppliers.service.ts`, `supplier-links.service.ts`.
`apps/market-web/src/components/logo-field.tsx`, `src/app/app/suppliers/own/[id]/page.tsx`,
`src/app/app/distributors/page.tsx`. Tests: `apps/api/test/api/market/custom-suppliers.test.ts`,
`public-suppliers.test.ts`, `supplier-to-manual.test.ts`,
`apps/market-web/e2e/manual-supplier-logo.pw.ts`.
