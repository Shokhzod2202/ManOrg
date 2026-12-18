-- Decided 2026-12-18 (owner): a store may give clients a percent off the part of a purchase they
-- pay by bank transfer (not the coupon part). 0 = off. Each purchase keeps the rate and the won
-- taken off at Pay, so a later change of the setting never changes it. Additive only.
ALTER TABLE "checkout_settings" ADD COLUMN "transfer_discount_bp" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "client_purchases" ADD COLUMN "transfer_discount_bp" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "client_purchases" ADD COLUMN "transfer_discount" INTEGER NOT NULL DEFAULT 0;
