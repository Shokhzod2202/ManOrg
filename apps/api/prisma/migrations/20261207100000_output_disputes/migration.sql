-- Decided 2026-11-29: a teammate's different number for a team output line, for the logger to decide.
-- CreateTable
CREATE TABLE "output_disputes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "logged_by" UUID NOT NULL,
    "work_date" DATE NOT NULL,
    "product_id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "logged_quantity" INTEGER NOT NULL,
    "raised_by" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" "decision_status" NOT NULL DEFAULT 'pending',
    "decided_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "output_disputes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "output_disputes_organization_id_logged_by_status_idx" ON "output_disputes"("organization_id", "logged_by", "status");

-- AddForeignKey
ALTER TABLE "output_disputes" ADD CONSTRAINT "output_disputes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "output_disputes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "output_disputes" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "output_disputes"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "output_disputes" TO manorg_app;
  END IF;
END $$;
