-- Store plan (decided 2026-12-06, docs/store/DECISIONS.md): an employee's stock count waits for an
-- admin to approve it; an admin's own count applies at once and is kept here as approved. Adds only.

-- CreateEnum
CREATE TYPE "stock_count_status" AS ENUM ('pending', 'approved', 'rejected');

-- CreateTable
CREATE TABLE "stock_counts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "status" "stock_count_status" NOT NULL DEFAULT 'pending',
    "lines" JSONB NOT NULL,
    "note" TEXT,
    "submitted_by" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "review_note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "stock_counts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_counts_organization_id_status_submitted_at_idx" ON "stock_counts"("organization_id", "status", "submitted_at");

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_location_id_organization_id_fkey" FOREIGN KEY ("location_id", "organization_id") REFERENCES "stock_locations"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (CLAUDE.md rule 1).
ALTER TABLE "stock_counts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_counts" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "stock_counts"
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());

-- A count is never deleted; reviewing it is an update.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    REVOKE DELETE ON TABLE "stock_counts" FROM manorg_app;
  END IF;
END $$;
