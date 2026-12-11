-- Decided 2026-12-11: a store picks how close a deposit name must be (low, normal, high).
-- An approval records the match type and the level. Low can approve when the name differs;
-- that transfer is marked. Additive: new columns and checks only.

ALTER TABLE "checkout_settings" ADD COLUMN "bank_sms_name_level" TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE "checkout_settings" ADD CONSTRAINT "checkout_settings_bank_sms_name_level_check"
  CHECK ("bank_sms_name_level" IN ('low', 'normal', 'high'));

ALTER TABLE "bank_sms_messages" ADD COLUMN "match_kind" TEXT;
ALTER TABLE "bank_sms_messages" ADD COLUMN "match_level" TEXT;
ALTER TABLE "bank_sms_messages" ADD CONSTRAINT "bank_sms_messages_match_kind_check"
  CHECK ("match_kind" IS NULL OR "match_kind" IN ('exact', 'truncated', 'partial', 'name_mismatch'));
ALTER TABLE "bank_sms_messages" ADD CONSTRAINT "bank_sms_messages_match_level_check"
  CHECK ("match_level" IS NULL OR "match_level" IN ('low', 'normal', 'high'));

ALTER TABLE "client_purchases" ADD COLUMN "sms_name_mismatch" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "coupon_orders" ADD COLUMN "sms_name_mismatch" BOOLEAN NOT NULL DEFAULT false;
