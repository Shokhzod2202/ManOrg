-- Roadmap "Store AI for shoppers", base version: clients ask what a store has and ask it to bring
-- things in. Off until the store turns it on. Additive.
ALTER TABLE "checkout_settings" ADD COLUMN "ask_enabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "item_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "product_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'open',
    "answer_note" TEXT,
    "answered_by" UUID,
    "answered_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "item_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "item_requests_status_check" CHECK (status IN ('open', 'arrived', 'declined'))
);
CREATE INDEX "item_requests_organization_id_status_created_at_idx"
  ON "item_requests"("organization_id", "status", "created_at");
CREATE INDEX "item_requests_user_id_idx" ON "item_requests"("user_id");
ALTER TABLE "item_requests" ADD CONSTRAINT "item_requests_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "item_requests" ADD CONSTRAINT "item_requests_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The store sees what its clients asked for; a client sees their own.
ALTER TABLE "item_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "item_requests" FORCE ROW LEVEL SECURITY;
CREATE POLICY store_or_client ON "item_requests"
  USING (organization_id = app_current_org() OR user_id = app_current_user())
  WITH CHECK (organization_id = app_current_org() OR user_id = app_current_user());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "item_requests" TO manorg_app;
    REVOKE DELETE ON "item_requests" FROM manorg_app;
  END IF;
END $$;
