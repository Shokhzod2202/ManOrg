-- Roadmap "Membership with perks": a client pays a store from their coupon balance and gets member
-- prices for some days. Off until the store turns it on. Additive.
ALTER TABLE "checkout_settings" ADD COLUMN "membership_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "checkout_settings" ADD COLUMN "membership_price" INTEGER NOT NULL DEFAULT 5000;
ALTER TABLE "checkout_settings" ADD COLUMN "membership_days" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "checkout_settings" ADD COLUMN "membership_discount_bp" INTEGER NOT NULL DEFAULT 500;

CREATE TABLE "client_memberships" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "days" INTEGER NOT NULL,
    "price" INTEGER NOT NULL,
    "discount_bp" INTEGER NOT NULL,
    "given_by" UUID,
    "reason" TEXT,
    "ended_at" TIMESTAMPTZ(3),
    "ended_by" UUID,
    "end_reason" TEXT,
    "refunded" INTEGER NOT NULL DEFAULT 0,
    "reminded_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "client_memberships_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "client_memberships_values_check"
      CHECK (ends_at > starts_at AND days > 0 AND price >= 0 AND refunded >= 0
        AND discount_bp BETWEEN 0 AND 9000)
);
CREATE INDEX "client_memberships_organization_id_user_id_ends_at_idx"
  ON "client_memberships"("organization_id", "user_id", "ends_at");
CREATE INDEX "client_memberships_user_id_idx" ON "client_memberships"("user_id");
ALTER TABLE "client_memberships" ADD CONSTRAINT "client_memberships_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The store sees its own members; the client sees their own memberships.
ALTER TABLE "client_memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "client_memberships" FORCE ROW LEVEL SECURITY;
CREATE POLICY store_or_client ON "client_memberships"
  USING (organization_id = app_current_org() OR user_id = app_current_user())
  WITH CHECK (organization_id = app_current_org() OR user_id = app_current_user());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "client_memberships" TO manorg_app;
    REVOKE DELETE ON "client_memberships" FROM manorg_app;
  END IF;
END $$;
