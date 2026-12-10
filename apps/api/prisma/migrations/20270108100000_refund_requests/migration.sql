-- Decided 2026-12-10 (owner): a client asks for a refund of a paid purchase; the store's admins
-- approve it (the usual refund) or decline it with a reason. Additive.
CREATE TABLE "refund_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "refund_account" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decline_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "refund_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "refund_requests_organization_id_status_created_at_idx"
  ON "refund_requests"("organization_id", "status", "created_at");
CREATE INDEX "refund_requests_user_id_idx" ON "refund_requests"("user_id");
CREATE UNIQUE INDEX "refund_requests_one_pending"
  ON "refund_requests" ("purchase_id") WHERE status = 'pending';
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_purchase_id_fkey"
  FOREIGN KEY ("purchase_id") REFERENCES "client_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_status_check"
  CHECK (status IN ('pending', 'approved', 'declined', 'cancelled'));

-- The store sees its own requests; the client sees theirs.
ALTER TABLE "refund_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refund_requests" FORCE ROW LEVEL SECURITY;
CREATE POLICY store_or_client ON "refund_requests"
  USING (organization_id = app_current_org() OR user_id = app_current_user())
  WITH CHECK (organization_id = app_current_org() OR user_id = app_current_user());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "refund_requests" TO manorg_app;
    REVOKE DELETE ON "refund_requests" FROM manorg_app;
  END IF;
END $$;
