-- Decided 2026-12-16 (owner): HayPay finds the store a client is standing in (within 100 m of
-- its pin) when they tap Scan. Additive only.

-- When the client was last found inside this store. Scanning needs a recent one unless the store
-- lets clients scan from anywhere.
ALTER TABLE "store_clients" ADD COLUMN "here_at" TIMESTAMPTZ(3);

-- The store admin's switch: let clients scan outside the store. Off by default.
ALTER TABLE "checkout_settings" ADD COLUMN "scan_anywhere" BOOLEAN NOT NULL DEFAULT false;
