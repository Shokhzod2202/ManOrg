-- Decided 2026-12-11 (owner): a store can have deliveries it accepts put into stock by itself.
-- Additive only: one column, off by default (a store opts in).
ALTER TABLE "organizations" ADD COLUMN "auto_receive_deliveries" BOOLEAN NOT NULL DEFAULT false;
