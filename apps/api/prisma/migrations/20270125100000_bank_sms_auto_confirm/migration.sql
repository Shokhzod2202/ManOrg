-- Decided 2026-12-11: a store can confirm bank-transfer payments from deposit SMS or push
-- notifications forwarded by the owner's Android phone. Additive: new columns and one new table.
-- The webhook secret is stored only as a hash and as ciphertext, never in the clear.

ALTER TABLE "checkout_settings" ADD COLUMN "bank_sms_bank" TEXT;
ALTER TABLE "checkout_settings" ADD COLUMN "bank_sms_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "checkout_settings" ADD COLUMN "bank_sms_secret_enc" TEXT;
ALTER TABLE "checkout_settings" ADD COLUMN "bank_sms_secret_hash" TEXT;
ALTER TABLE "checkout_settings" ADD COLUMN "bank_sms_window_hours" INTEGER NOT NULL DEFAULT 48;

ALTER TABLE "checkout_settings" ADD CONSTRAINT "checkout_settings_bank_sms_bank_check"
  CHECK ("bank_sms_bank" IS NULL OR "bank_sms_bank" IN (
    'kb', 'shinhan', 'woori', 'hana', 'nh', 'ibk', 'kakaobank', 'toss', 'other'
  ));
ALTER TABLE "checkout_settings" ADD CONSTRAINT "checkout_settings_bank_sms_window_check"
  CHECK ("bank_sms_window_hours" BETWEEN 1 AND 168);

ALTER TABLE "client_purchases" ADD COLUMN "sms_received_at" TIMESTAMPTZ(3);
ALTER TABLE "coupon_orders" ADD COLUMN "sms_received_at" TIMESTAMPTZ(3);

CREATE TABLE "bank_sms_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "message_hash" TEXT NOT NULL,
    "raw_body" TEXT NOT NULL,
    "bank" TEXT NOT NULL,
    "amount" INTEGER,
    "depositor" TEXT,
    "result" TEXT NOT NULL,
    "purchase_id" UUID,
    "coupon_order_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bank_sms_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bank_sms_messages_result_check"
      CHECK ("result" IN ('approved', 'ambiguous', 'unmatched', 'unparsed', 'disabled')),
    CONSTRAINT "bank_sms_messages_bank_check"
      CHECK ("bank" IN ('kb', 'shinhan', 'woori', 'hana', 'nh', 'ibk', 'kakaobank', 'toss', 'other'))
);

CREATE UNIQUE INDEX "bank_sms_messages_organization_id_message_hash_key"
  ON "bank_sms_messages" ("organization_id", "message_hash");
CREATE INDEX "bank_sms_messages_organization_id_created_at_idx"
  ON "bank_sms_messages" ("organization_id", "created_at");

ALTER TABLE "bank_sms_messages" ADD CONSTRAINT "bank_sms_messages_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_sms_messages" ADD CONSTRAINT "bank_sms_messages_purchase_id_fkey"
  FOREIGN KEY ("purchase_id") REFERENCES "client_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_sms_messages" ADD CONSTRAINT "bank_sms_messages_coupon_order_id_fkey"
  FOREIGN KEY ("coupon_order_id") REFERENCES "coupon_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "bank_sms_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bank_sms_messages" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bank_sms_messages"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT ON "bank_sms_messages" TO manorg_app;
    REVOKE UPDATE, DELETE ON "bank_sms_messages" FROM manorg_app;
  END IF;
END $$;
