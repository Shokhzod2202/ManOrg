-- Decided 2026-12-29 (owner, native apps plan): two phone apps, Haydar Systems for people who run
-- organizations and HayPay for clients. A phone's token belongs to one of them, so a message about
-- someone's own shopping never appears in the work app. Existing tokens are the work app's.
ALTER TABLE "device_tokens" ADD COLUMN "app" TEXT NOT NULL DEFAULT 'systems';
