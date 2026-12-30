-- Decided 2026-12-30: a distributor's credit limit per store (docs/decisions/2026-12-30-credit-limits.md).
-- Additive: two columns on the link, one on orders. Empty means no limit, as before.

ALTER TABLE "contractor_links"
  ADD COLUMN "credit_limit" INTEGER,
  ADD COLUMN "credit_block" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "orders" ADD COLUMN "credit_over" INTEGER;
