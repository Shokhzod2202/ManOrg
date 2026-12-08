-- Decided 2026-12-08 (owner): the truck, orders saved to finish later. Additive only; a draft is
-- closed (closed_at), never deleted.
CREATE TABLE "order_drafts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "supplier_org_id" UUID NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "delivery_date" DATE,
    "closed_at" TIMESTAMPTZ(3),
    "closed_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_drafts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "order_drafts_closed_reason_check"
      CHECK ("closed_reason" IS NULL OR "closed_reason" IN ('discarded', 'placed'))
);

CREATE INDEX "order_drafts_organization_id_user_id_closed_at_idx"
  ON "order_drafts"("organization_id", "user_id", "closed_at");

-- One open draft per person and supplier.
CREATE UNIQUE INDEX "order_drafts_one_open_per_supplier"
  ON "order_drafts"("organization_id", "user_id", "supplier_org_id")
  WHERE "closed_at" IS NULL;

ALTER TABLE "order_drafts" ADD CONSTRAINT "order_drafts_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "order_drafts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_drafts" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "order_drafts"
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());
