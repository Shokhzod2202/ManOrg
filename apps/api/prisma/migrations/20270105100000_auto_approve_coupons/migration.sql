-- Decided 2026-12-10 (owner): coupons bought by transfer have their own automatic approval, off by
-- default and separate from purchases. Additive: a new column.
ALTER TABLE "checkout_settings" ADD COLUMN "auto_approve_coupons" BOOLEAN NOT NULL DEFAULT false;
