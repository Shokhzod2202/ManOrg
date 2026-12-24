-- Decided 2026-12-24 (owner): a coupon approved from a bank SMS waits in "To glance at" until an
-- admin taps "Looks right" (transfer_checked_at, already there) or "Something's wrong", which puts
-- it on hold with a note. A hold never takes coupon money back. Additive: nullable columns only.
ALTER TABLE "coupon_orders" ADD COLUMN "held_at" TIMESTAMPTZ(3);
ALTER TABLE "coupon_orders" ADD COLUMN "held_by" UUID;
ALTER TABLE "coupon_orders" ADD COLUMN "held_note" TEXT;
