-- Decided 2026-12-06: admins log and correct anyone's output; each line records who saved its
-- number last, so the screens can say "logged by" or "changed by" an admin. Adds only.

-- AlterTable
ALTER TABLE "output_entries" ADD COLUMN     "entered_by" UUID;
