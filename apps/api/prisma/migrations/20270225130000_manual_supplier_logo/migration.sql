-- Decided 2026-12-26 (owner): a Manual supplier can have a logo, shown in the Suppliers list and on
-- its page. Only adds; empty means no logo.
ALTER TABLE "custom_suppliers" ADD COLUMN "logo_key" TEXT;
