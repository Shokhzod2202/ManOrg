-- Decided 2026-12-30: Pay later. A store that turns it on lets a known client take the items now and
-- send the transfer by a date. Off by default; existing purchases and settings keep their values.
ALTER TABLE "checkout_settings" ADD COLUMN "pay_later_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "checkout_settings" ADD COLUMN "pay_later_max" INTEGER NOT NULL DEFAULT 30000;
ALTER TABLE "checkout_settings" ADD COLUMN "pay_later_days" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "client_purchases" ADD COLUMN "pay_later_at" TIMESTAMPTZ(3);
ALTER TABLE "client_purchases" ADD COLUMN "pay_by" DATE;
ALTER TABLE "client_purchases" ADD COLUMN "pay_later_reminded_at" TIMESTAMPTZ(3);
CREATE INDEX "client_purchases_organization_id_pay_by_idx" ON "client_purchases"("organization_id", "pay_by");
