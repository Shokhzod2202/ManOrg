-- Decided 2026-12-03: a pause made by End shift because the day's output was missing, so saving
-- the output can end the shift. Adds only.

-- AlterTable
ALTER TABLE "punch_events" ADD COLUMN     "end_requested" BOOLEAN NOT NULL DEFAULT false;
