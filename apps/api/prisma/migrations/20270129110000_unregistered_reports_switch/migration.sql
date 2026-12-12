-- Decided 2026-12-12 (owner): store admins can turn the reports of unknown barcodes on and off.
-- On by default, so the reports keep working for stores that already have settings.
ALTER TABLE "checkout_settings" ADD COLUMN "unregistered_reports" BOOLEAN NOT NULL DEFAULT true;
