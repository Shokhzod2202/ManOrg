-- Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md PRM-1 to PRM-7): a
-- distributor names its own store groups and promotes products to chosen groups, tiers, all its
-- stores or public catalog visitors. A promotion is placement only, never a price. Additive: five
-- new tables; nothing is deleted (groups are archived, members removed with a date, promotions ended).
CREATE TABLE "store_groups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "store_groups_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "store_groups_organization_id_idx" ON "store_groups" ("organization_id");
ALTER TABLE "store_groups" ADD CONSTRAINT "store_groups_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "store_group_members" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "store_org_id" UUID NOT NULL,
    "added_by" UUID NOT NULL,
    "added_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(3),
    "removed_by" UUID,
    CONSTRAINT "store_group_members_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "store_group_members_organization_id_group_id_idx"
  ON "store_group_members" ("organization_id", "group_id");
CREATE INDEX "store_group_members_organization_id_store_org_id_idx"
  ON "store_group_members" ("organization_id", "store_org_id");
ALTER TABLE "store_group_members" ADD CONSTRAINT "store_group_members_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "store_group_members" ADD CONSTRAINT "store_group_members_group_id_fkey"
  FOREIGN KEY ("group_id") REFERENCES "store_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "promotions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "note" TEXT,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "all_stores" BOOLEAN NOT NULL DEFAULT false,
    "public_visitors" BOOLEAN NOT NULL DEFAULT false,
    "group_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    "tier_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    "status" TEXT NOT NULL DEFAULT 'active',
    "ended_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "promotions_status_check" CHECK ("status" IN ('active', 'paused', 'ended'))
);
CREATE INDEX "promotions_organization_id_ends_at_idx" ON "promotions" ("organization_id", "ends_at");
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "promotion_products" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "promotion_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "removed_at" TIMESTAMPTZ(3),
    CONSTRAINT "promotion_products_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "promotion_products_organization_id_promotion_id_idx"
  ON "promotion_products" ("organization_id", "promotion_id");
ALTER TABLE "promotion_products" ADD CONSTRAINT "promotion_products_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "promotion_products" ADD CONSTRAINT "promotion_products_promotion_id_fkey"
  FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "promotion_products" ADD CONSTRAINT "promotion_products_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "promotion_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "promotion_id" UUID NOT NULL,
    "store_org_id" UUID,
    "product_id" UUID,
    "kind" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "promotion_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "promotion_events_kind_check" CHECK ("kind" IN ('seen', 'added', 'ordered'))
);
CREATE INDEX "promotion_events_organization_id_promotion_id_idx"
  ON "promotion_events" ("organization_id", "promotion_id");
ALTER TABLE "promotion_events" ADD CONSTRAINT "promotion_events_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "promotion_events" ADD CONSTRAINT "promotion_events_promotion_id_fkey"
  FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['store_groups', 'store_group_members', 'promotions', 'promotion_products', 'promotion_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "store_groups", "store_group_members", "promotions", "promotion_products" TO manorg_app;
    REVOKE DELETE ON "store_groups", "store_group_members", "promotions", "promotion_products" FROM manorg_app;
    GRANT SELECT, INSERT ON "promotion_events" TO manorg_app;
    REVOKE UPDATE, DELETE ON "promotion_events" FROM manorg_app;
  END IF;
END $$;
