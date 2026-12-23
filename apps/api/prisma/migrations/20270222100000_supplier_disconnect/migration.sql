-- Decided 2026-12-22 (owner): a store disconnects a supplier. Additive only: a new link status and
-- two columns saying when and by whom. Old orders, deliveries and payments stay where they are.
ALTER TYPE "link_status" ADD VALUE IF NOT EXISTS 'disconnected';
ALTER TABLE "contractor_links" ADD COLUMN "disconnected_at" TIMESTAMPTZ(3);
ALTER TABLE "contractor_links" ADD COLUMN "disconnected_by" UUID;
