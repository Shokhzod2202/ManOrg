-- Decided 2026-12-12 (owner: scanning goes on when the connection drops): the phone sends each
-- scan with a key and sends it again after a lost answer; the basket keeps the last keys so the
-- same scan is never added twice. Additive only.

ALTER TABLE "client_purchases" ADD COLUMN "scan_keys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
