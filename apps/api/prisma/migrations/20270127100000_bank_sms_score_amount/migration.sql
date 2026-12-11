-- Decided 2026-12-11: an approval stores the name score, and Low may approve a deposit
-- within 10% of the order. That inexact amount is marked on the message and on the order.
-- Reparsing a stored message needs UPDATE. DELETE stays revoked. Additive only.

ALTER TABLE "bank_sms_messages" ADD COLUMN "match_score" INTEGER;
ALTER TABLE "bank_sms_messages" ADD CONSTRAINT "bank_sms_messages_match_score_check"
  CHECK ("match_score" IS NULL OR ("match_score" >= 0 AND "match_score" <= 100));
ALTER TABLE "bank_sms_messages" ADD COLUMN "amount_differs" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "client_purchases" ADD COLUMN "sms_amount_differs" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "client_purchases" ADD COLUMN "sms_deposit_amount" INTEGER;

ALTER TABLE "coupon_orders" ADD COLUMN "sms_amount_differs" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "coupon_orders" ADD COLUMN "sms_deposit_amount" INTEGER;

GRANT UPDATE ON "bank_sms_messages" TO manorg_app;
