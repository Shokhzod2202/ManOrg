-- Decided 2026-12-21 (owner): a client is connected to a store automatically when HayPay finds
-- them within this many metres of the store's pin. 40 m by default; each store's admin can change
-- it (20 to 500 m). Additive only.
ALTER TABLE "checkout_settings" ADD COLUMN "join_radius_m" INTEGER NOT NULL DEFAULT 40;
