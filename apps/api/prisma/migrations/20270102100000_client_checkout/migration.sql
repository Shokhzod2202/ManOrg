-- Decided 2026-12-09 (owner, docs/client/MANUAL.md): clients and Handheld Checkout. A client is a
-- person who buys in a store with their own phone, pays by bank transfer or coupon, and shows a
-- one-time QR pass that store staff check. Adds only: new tables, indexes, policies and grants.

-- CreateTable
CREATE TABLE "client_profiles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "phone" TEXT NOT NULL,
    "phone_verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_join_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "last_used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_join_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_clients" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'link',
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_visit_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "left_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checkout_settings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "bank_name" TEXT NOT NULL DEFAULT '',
    "account_number" TEXT NOT NULL DEFAULT '',
    "account_holder" TEXT NOT NULL DEFAULT '',
    "auto_approve_transfers" BOOLEAN NOT NULL DEFAULT false,
    "pass_minutes" INTEGER NOT NULL DEFAULT 30,
    "basket_hours" INTEGER NOT NULL DEFAULT 12,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "checkout_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "removed_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_prices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "price" INTEGER NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "new_products" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "until" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "new_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_purchases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "total" INTEGER NOT NULL DEFAULT 0,
    "item_count" INTEGER NOT NULL DEFAULT 0,
    "coupon_amount" INTEGER NOT NULL DEFAULT 0,
    "transfer_amount" INTEGER NOT NULL DEFAULT 0,
    "coupon_group_id" UUID,
    "last_activity_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ordered_at" TIMESTAMPTZ(3),
    "sent_at" TIMESTAMPTZ(3),
    "paid_at" TIMESTAMPTZ(3),
    "checked_at" TIMESTAMPTZ(3),
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "reject_reason" TEXT,
    "auto_approved" BOOLEAN NOT NULL DEFAULT false,
    "transfer_checked_at" TIMESTAMPTZ(3),
    "transfer_checked_by" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "refunded_at" TIMESTAMPTZ(3),
    "refunded_by" UUID,
    "refund_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_purchase_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" INTEGER NOT NULL,
    "price_source" TEXT NOT NULL,
    "scale_label" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_purchase_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_passes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "used_by" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_passes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_groups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_group_stores" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "added_by" UUID NOT NULL,
    "added_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(3),
    "removed_by" UUID,

    CONSTRAINT "coupon_group_stores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_offers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "price" INTEGER NOT NULL,
    "value" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "price" INTEGER NOT NULL,
    "value" INTEGER NOT NULL,
    "coupon_group_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'pending_payment',
    "sent_at" TIMESTAMPTZ(3),
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "reject_reason" TEXT,
    "auto_approved" BOOLEAN NOT NULL DEFAULT false,
    "transfer_checked_at" TIMESTAMPTZ(3),
    "transfer_checked_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_ledger" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "coupon_group_id" UUID,
    "amount" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "purchase_id" UUID,
    "coupon_order_id" UUID,
    "reason" TEXT,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "client_profiles_user_id_key" ON "client_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "client_profiles_phone_key" ON "client_profiles"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "client_join_links_token_key" ON "client_join_links"("token");

-- CreateIndex
CREATE INDEX "client_join_links_organization_id_idx" ON "client_join_links"("organization_id");

-- CreateIndex
CREATE INDEX "store_clients_user_id_idx" ON "store_clients"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "store_clients_organization_id_user_id_key" ON "store_clients"("organization_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "checkout_settings_organization_id_key" ON "checkout_settings"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "menu_items_organization_id_product_id_key" ON "menu_items"("organization_id", "product_id");

-- CreateIndex
CREATE INDEX "app_prices_organization_id_product_id_starts_at_idx" ON "app_prices"("organization_id", "product_id", "starts_at");

-- CreateIndex
CREATE INDEX "new_products_organization_id_product_id_idx" ON "new_products"("organization_id", "product_id");

-- CreateIndex
CREATE INDEX "client_purchases_organization_id_status_created_at_idx" ON "client_purchases"("organization_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "client_purchases_user_id_created_at_idx" ON "client_purchases"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "client_purchase_lines_purchase_id_idx" ON "client_purchase_lines"("purchase_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_passes_token_hash_key" ON "purchase_passes"("token_hash");

-- CreateIndex
CREATE INDEX "purchase_passes_purchase_id_idx" ON "purchase_passes"("purchase_id");

-- CreateIndex
CREATE INDEX "coupon_group_stores_organization_id_idx" ON "coupon_group_stores"("organization_id");

-- CreateIndex
CREATE INDEX "coupon_group_stores_group_id_idx" ON "coupon_group_stores"("group_id");

-- CreateIndex
CREATE INDEX "coupon_orders_organization_id_status_idx" ON "coupon_orders"("organization_id", "status");

-- CreateIndex
CREATE INDEX "coupon_orders_user_id_idx" ON "coupon_orders"("user_id");

-- CreateIndex
CREATE INDEX "coupon_ledger_user_id_coupon_group_id_idx" ON "coupon_ledger"("user_id", "coupon_group_id");

-- CreateIndex
CREATE INDEX "coupon_ledger_organization_id_user_id_idx" ON "coupon_ledger"("organization_id", "user_id");

-- AddForeignKey
ALTER TABLE "client_join_links" ADD CONSTRAINT "client_join_links_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_clients" ADD CONSTRAINT "store_clients_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkout_settings" ADD CONSTRAINT "checkout_settings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_product_id_organization_id_fkey" FOREIGN KEY ("product_id", "organization_id") REFERENCES "products"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_prices" ADD CONSTRAINT "app_prices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_prices" ADD CONSTRAINT "app_prices_product_id_organization_id_fkey" FOREIGN KEY ("product_id", "organization_id") REFERENCES "products"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "new_products" ADD CONSTRAINT "new_products_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "new_products" ADD CONSTRAINT "new_products_product_id_organization_id_fkey" FOREIGN KEY ("product_id", "organization_id") REFERENCES "products"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_purchases" ADD CONSTRAINT "client_purchases_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_purchase_lines" ADD CONSTRAINT "client_purchase_lines_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "client_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_purchase_lines" ADD CONSTRAINT "client_purchase_lines_product_id_organization_id_fkey" FOREIGN KEY ("product_id", "organization_id") REFERENCES "products"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_passes" ADD CONSTRAINT "purchase_passes_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "client_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_group_stores" ADD CONSTRAINT "coupon_group_stores_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "coupon_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_offers" ADD CONSTRAINT "coupon_offers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_orders" ADD CONSTRAINT "coupon_orders_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "coupon_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- CHECK constraints for the status and kind columns.
ALTER TABLE "client_purchases" ADD CONSTRAINT "client_purchases_status_check"
  CHECK (status IN ('open', 'pending_payment', 'paid', 'checked', 'rejected', 'cancelled', 'refunded'));
ALTER TABLE "client_purchases" ADD CONSTRAINT "client_purchases_amounts_check"
  CHECK (total >= 0 AND coupon_amount >= 0 AND transfer_amount >= 0);
ALTER TABLE "client_purchase_lines" ADD CONSTRAINT "client_purchase_lines_amounts_check"
  CHECK (quantity > 0 AND unit_price > 0);
ALTER TABLE "coupon_orders" ADD CONSTRAINT "coupon_orders_status_check"
  CHECK (status IN ('pending_payment', 'approved', 'rejected', 'cancelled'));
ALTER TABLE "coupon_offers" ADD CONSTRAINT "coupon_offers_amounts_check"
  CHECK (price > 0 AND value >= price);
ALTER TABLE "coupon_ledger" ADD CONSTRAINT "coupon_ledger_kind_check"
  CHECK (kind IN ('top_up', 'hold', 'release', 'spend', 'refund', 'adjust'));
ALTER TABLE "store_clients" ADD CONSTRAINT "store_clients_source_check"
  CHECK (source IN ('link', 'qr'));

-- One open basket per client and store; a store is in at most one coupon group at a time.
CREATE UNIQUE INDEX "client_purchases_one_open_basket"
  ON "client_purchases" ("organization_id", "user_id") WHERE status = 'open';
CREATE UNIQUE INDEX "coupon_group_stores_one_active"
  ON "coupon_group_stores" ("organization_id") WHERE removed_at IS NULL;

-- ---------------------------------------------------------------------------
-- Row-level security (CLAUDE.md rule 1).
-- ---------------------------------------------------------------------------

-- The store's own tables: visible and writable only inside the store.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'client_join_links', 'checkout_settings', 'menu_items', 'app_prices', 'new_products',
    'coupon_offers'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org())',
      t);
  END LOOP;
END $$;

-- Rows that belong to a store and one client: the store sees its own, the client sees theirs in
-- every store (their history, their coupons).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'store_clients', 'client_purchases', 'client_purchase_lines', 'purchase_passes',
    'coupon_orders', 'coupon_ledger'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY store_or_client ON %I USING (organization_id = app_current_org() OR user_id = app_current_user()) WITH CHECK (organization_id = app_current_org() OR user_id = app_current_user())',
      t);
  END LOOP;
END $$;

-- A client's profile: the client, and the stores they are connected to (to see the phone number).
ALTER TABLE "client_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "client_profiles" FORCE ROW LEVEL SECURITY;
CREATE POLICY client_profile_read ON "client_profiles" FOR SELECT
  USING (
    user_id = app_current_user()
    OR EXISTS (
      SELECT 1 FROM store_clients sc
      WHERE sc.user_id = client_profiles.user_id AND sc.organization_id = app_current_org()
    )
  );
CREATE POLICY client_profile_insert ON "client_profiles" FOR INSERT
  WITH CHECK (user_id = app_current_user());
CREATE POLICY client_profile_update ON "client_profiles" FOR UPDATE
  USING (user_id = app_current_user()) WITH CHECK (user_id = app_current_user());

-- Coupon groups: each store sees its own rows. A client (signed in, outside any store) reads
-- them to see which stores a balance works in; that is not secret.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coupon_groups', 'coupon_group_stores'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org())',
      t);
    EXECUTE format(
      'CREATE POLICY client_read ON %I FOR SELECT USING (app_current_org() IS NULL AND app_current_user() IS NOT NULL)',
      t);
  END LOOP;
END $$;

DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    FOREACH t IN ARRAY ARRAY[
      'client_profiles', 'client_join_links', 'store_clients', 'checkout_settings', 'menu_items',
      'app_prices', 'new_products', 'client_purchases', 'client_purchase_lines',
      'purchase_passes', 'coupon_groups', 'coupon_group_stores', 'coupon_offers',
      'coupon_orders'
    ] LOOP
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO manorg_app', t);
      -- Rows are never deleted; ending something sets a date. Only a line of an open basket
      -- may be removed (the client takes it out before paying).
      IF t <> 'client_purchase_lines' THEN
        EXECUTE format('REVOKE DELETE ON %I FROM manorg_app', t);
      END IF;
    END LOOP;
    -- Coupon money is append-only: no updates or deletes.
    GRANT SELECT, INSERT ON "coupon_ledger" TO manorg_app;
    REVOKE UPDATE, DELETE ON "coupon_ledger" FROM manorg_app;
  END IF;
END $$;
