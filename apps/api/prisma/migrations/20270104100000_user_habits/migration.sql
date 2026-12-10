-- Decided 2026-12-10 (owner): smart defaults learn each person's habits (which report view they
-- open, how long an order should last…) so the app opens on what they usually pick. One row per
-- person, organization and choice; `counts` holds how often each value was picked.
-- Additive only: a new table.
CREATE TABLE "user_habits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "counts" JSONB NOT NULL DEFAULT '{}',
    "last_value" TEXT NOT NULL,
    "uses" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_habits_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "user_habits_organization_id_user_id_key_key" ON "user_habits" ("organization_id", "user_id", "key");
ALTER TABLE "user_habits" ADD CONSTRAINT "user_habits_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "user_habits" ADD CONSTRAINT "user_habits_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "user_habits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_habits" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "user_habits"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    -- A person may clear what the app learned about them (Settings → Smart defaults).
    GRANT SELECT, INSERT, UPDATE, DELETE ON "user_habits" TO manorg_app;
  END IF;
END $$;
