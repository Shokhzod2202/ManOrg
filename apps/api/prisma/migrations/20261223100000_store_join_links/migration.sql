-- Decided 2026-12-07 (owner): a distributor (or producer) shares a join link; a store that opens it
-- sees the seller and asks to buy in one tap (signing up or in first if needed); the seller
-- accepts. Adds only.

-- CreateTable
CREATE TABLE "store_join_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "last_used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_join_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "store_join_links_token_key" ON "store_join_links"("token");

-- CreateIndex
CREATE INDEX "store_join_links_organization_id_idx" ON "store_join_links"("organization_id");

-- AddForeignKey
ALTER TABLE "store_join_links" ADD CONSTRAINT "store_join_links_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "store_join_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "store_join_links" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "store_join_links"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "store_join_links" TO manorg_app;
  END IF;
END $$;
