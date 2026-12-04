-- Store platform M0 (decided 2026-12-04, docs/STORE-PLATFORM.md): the distributor organization type,
-- and the platform's system admins with a log of what they open. Adds only.

-- AlterEnum
ALTER TYPE "organization_type" ADD VALUE IF NOT EXISTS 'distributor';

-- CreateTable
CREATE TABLE "platform_admins" (
    "user_id" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'owner',
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_admins_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "platform_admins_role_check" CHECK ("role" IN ('owner', 'support'))
);

-- CreateTable
CREATE TABLE "platform_access_log" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "admin_user_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "target_org_id" UUID,
    "target_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_access_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "platform_access_log_created_at_idx" ON "platform_access_log"("created_at");

-- CreateIndex
CREATE INDEX "platform_access_log_target_org_id_created_at_idx" ON "platform_access_log"("target_org_id", "created_at");

-- AddForeignKey
ALTER TABLE "platform_admins" ADD CONSTRAINT "platform_admins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_access_log" ADD CONSTRAINT "platform_access_log_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_access_log" ADD CONSTRAINT "platform_access_log_target_org_id_fkey" FOREIGN KEY ("target_org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_access_log" ADD CONSTRAINT "platform_access_log_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Who is a system admin right now. True only when the request asked for system admin mode
-- (app.platform_admin = 'on', set by the platform-admin API after its guard) AND the signed-in
-- user has an active platform_admins row. So an admin's ordinary use of the app sees nothing extra.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_admin() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT COALESCE(current_setting('app.platform_admin', true), '') = 'on'
       AND EXISTS (
         SELECT 1 FROM platform_admins
         WHERE user_id = app_current_user() AND revoked_at IS NULL
       )
  $$;

-- platform_admins: a person reads only their own row; the API never writes it. Not FORCEd, so the
-- database owner (the platform-admin:add script) manages it.
ALTER TABLE "platform_admins" ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_admins_self ON "platform_admins" FOR SELECT
  USING (user_id = app_current_user());

-- platform_access_log: written and read only in system admin mode; append-only.
ALTER TABLE "platform_access_log" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "platform_access_log" FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_access_log_read ON "platform_access_log" FOR SELECT
  USING (app_platform_admin());
CREATE POLICY platform_access_log_create ON "platform_access_log" FOR INSERT
  WITH CHECK (app_platform_admin() AND admin_user_id = app_current_user());

-- Read-only access for system admins to the tables the M0 console lists. Policies are permissive,
-- so these add to the existing tenant policies; organizations and users are already readable.
CREATE POLICY platform_admin_read ON "memberships" FOR SELECT USING (app_platform_admin());
CREATE POLICY platform_admin_read ON "contractor_links" FOR SELECT USING (app_platform_admin());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE "platform_admins" FROM manorg_app;
    REVOKE UPDATE, DELETE ON TABLE "platform_access_log" FROM manorg_app;
    GRANT EXECUTE ON FUNCTION app_platform_admin() TO manorg_app;
  END IF;
END $$;
