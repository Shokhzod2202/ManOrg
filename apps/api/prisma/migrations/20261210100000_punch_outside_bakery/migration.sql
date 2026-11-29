-- Decided 2026-11-29: a pause, resume or end pressed away from the bakery is kept and marked.
ALTER TABLE "punch_events" ADD COLUMN "outside_bakery" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "punch_events" ADD COLUMN "distance_m" INTEGER;
