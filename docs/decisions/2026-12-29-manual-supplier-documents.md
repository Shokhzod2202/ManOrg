# Manual suppliers have a Documents tab (owner, 2026-12-29)

**Decision.** A Manual supplier's page has a Documents tab, as a connected supplier's has. The store fills in the supplier's business details (registration number, representative, address, phone, email for tax invoices) and files its documents: business registration, halal certificate or another one, with a valid-until date. An expired one is marked, as on a connected supplier. Only the store sees them, also when the supplier is public. Whoever may edit Manual suppliers may change them, so Managers too. Taking a document off keeps its row and file. Every change is audited.

**Why.** Issue 167: the owner approved giving Manual suppliers the features of connected ones.

**Where.** `apps/api/src/market/custom-supplier-docs.*`, migration `20270225230000_manual_supplier_documents`, `apps/market-web/src/components/own-supplier-docs.tsx`, `apps/market-web/src/components/shared-docs.tsx`.
