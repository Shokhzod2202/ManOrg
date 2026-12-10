-- Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md SDD-5): deleting what smart
-- defaults learned takes several steps and can be undone for 30 days. A deleted choice gets
-- deleted_at and stops being used at once; a daily job removes it for good after 30 days.
-- Additive: one nullable column.
ALTER TABLE "user_habits" ADD COLUMN "deleted_at" TIMESTAMPTZ(3);
