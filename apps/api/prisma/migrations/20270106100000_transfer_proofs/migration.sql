-- Decided 2026-12-10 (owner): a transfer is only marked sent with a screenshot or other proof.
-- Additive: nullable columns; purchases and coupons sent before this keep no proof.
ALTER TABLE "client_purchases" ADD COLUMN "proof_key" TEXT;
ALTER TABLE "client_purchases" ADD COLUMN "proof_type" TEXT;
ALTER TABLE "coupon_orders" ADD COLUMN "proof_key" TEXT;
ALTER TABLE "coupon_orders" ADD COLUMN "proof_type" TEXT;
