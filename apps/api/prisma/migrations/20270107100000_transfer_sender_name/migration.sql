-- Decided 2026-12-10 (owner): the name the client's bank shows on a transfer, so staff can match
-- it in the bank app. Additive: a remembered default on the profile, and the name used per transfer.
ALTER TABLE "client_profiles" ADD COLUMN "bank_holder_name" TEXT NOT NULL DEFAULT '';
ALTER TABLE "client_purchases" ADD COLUMN "sender_name" TEXT;
ALTER TABLE "coupon_orders" ADD COLUMN "sender_name" TEXT;
