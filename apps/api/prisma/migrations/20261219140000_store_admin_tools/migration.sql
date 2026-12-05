-- Store platform M5 (decided 2026-12-04, docs/store/DESIGN.md sections 9 and 10): API key scopes and
-- end dates, subscriptions, organization suspension, announcements and ads with consent. Adds only.

-- AlterTable
ALTER TABLE "agent_keys" ADD COLUMN     "expires_at" TIMESTAMPTZ(3),
ADD COLUMN     "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "suspended_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "plans" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price_monthly" INTEGER NOT NULL DEFAULT 0,
    "features" JSONB NOT NULL DEFAULT '[]',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'trial',
    "trial_ends_at" TIMESTAMPTZ(3),
    "current_period_end" TIMESTAMPTZ(3),
    "note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "link_url" TEXT,
    "audience" JSONB NOT NULL DEFAULT '{}',
    "channels" TEXT[] DEFAULT ARRAY['in_app']::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'draft',
    "starts_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMPTZ(3),
    "sent_at" TIMESTAMPTZ(3),
    "sent_count" INTEGER NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement_receipts" (
    "announcement_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "seen_at" TIMESTAMPTZ(3),
    "clicked_at" TIMESTAMPTZ(3),
    "dismissed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcement_receipts_pkey" PRIMARY KEY ("announcement_id","user_id")
);

-- CreateTable
CREATE TABLE "marketing_consents" (
    "user_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "consented_at" TIMESTAMPTZ(3),
    "withdrawn_at" TIMESTAMPTZ(3),
    "night_ok" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_consents_pkey" PRIMARY KEY ("user_id","channel")
);

-- CreateIndex
CREATE UNIQUE INDEX "plans_code_key" ON "plans"("code");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_organization_id_key" ON "subscriptions"("organization_id");

-- CreateIndex
CREATE INDEX "announcements_status_starts_at_idx" ON "announcements"("status", "starts_at");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_receipts" ADD CONSTRAINT "announcement_receipts_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "announcements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_receipts" ADD CONSTRAINT "announcement_receipts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_consents" ADD CONSTRAINT "marketing_consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_status_check"
  CHECK ("status" IN ('trial', 'active', 'past_due', 'cancelled'));
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_kind_check" CHECK ("kind" IN ('notice', 'ad'));
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_status_check"
  CHECK ("status" IN ('draft', 'published', 'withdrawn'));

-- The free beta plan every organization starts on (design Q8 default).
INSERT INTO "plans" ("code", "name", "price_monthly", "features")
VALUES ('beta', 'Free beta', 0, '["Everything during the beta"]');

-- ---------------------------------------------------------------------------
-- Row-level security (CLAUDE.md rule 1).
-- ---------------------------------------------------------------------------

-- plans: anyone signed in reads them; only the system admin changes them.
ALTER TABLE "plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plans" FORCE ROW LEVEL SECURITY;
CREATE POLICY plans_read ON "plans" FOR SELECT USING (app_current_user() IS NOT NULL);
CREATE POLICY plans_admin ON "plans" USING (app_platform_admin()) WITH CHECK (app_platform_admin());

-- subscriptions: an organization reads its own; the system admin reads and writes all.
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscriptions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON "subscriptions" FOR SELECT USING (organization_id = app_current_org());
CREATE POLICY platform_admin_all ON "subscriptions"
  USING (app_platform_admin()) WITH CHECK (app_platform_admin());

-- announcements: people read published ones (the API filters by audience); the system admin
-- writes them.
ALTER TABLE "announcements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "announcements" FORCE ROW LEVEL SECURITY;
CREATE POLICY announcements_read ON "announcements" FOR SELECT
  USING (status = 'published' AND app_current_user() IS NOT NULL);
CREATE POLICY platform_admin_all ON "announcements"
  USING (app_platform_admin()) WITH CHECK (app_platform_admin());

-- announcement_receipts and marketing_consents: each person their own; the system admin reads.
ALTER TABLE "announcement_receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "announcement_receipts" FORCE ROW LEVEL SECURITY;
CREATE POLICY own_rows ON "announcement_receipts"
  USING (user_id = app_current_user()) WITH CHECK (user_id = app_current_user());
CREATE POLICY platform_admin_read ON "announcement_receipts" FOR SELECT USING (app_platform_admin());

ALTER TABLE "marketing_consents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "marketing_consents" FORCE ROW LEVEL SECURITY;
CREATE POLICY own_rows ON "marketing_consents"
  USING (user_id = app_current_user()) WITH CHECK (user_id = app_current_user());
CREATE POLICY platform_admin_read ON "marketing_consents" FOR SELECT USING (app_platform_admin());

-- Support actions: in system admin mode the console may also change organization rows (suspend),
-- memberships (hand over ownership) and write the matching audit entry in that organization.
CREATE POLICY platform_admin_update ON "organizations" FOR UPDATE
  USING (app_platform_admin()) WITH CHECK (app_platform_admin());
CREATE POLICY platform_admin_update ON "memberships" FOR UPDATE
  USING (app_platform_admin()) WITH CHECK (app_platform_admin());
CREATE POLICY platform_admin_create ON "audit_log" FOR INSERT WITH CHECK (app_platform_admin());

-- Scheduled jobs (BullMQ, no signed-in person) mark announcements sent and read ad consent. The
-- API sets app.system_job only inside the job runner, like the other app.* settings.
CREATE OR REPLACE FUNCTION app_system_job() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$ SELECT COALESCE(current_setting('app.system_job', true), '') = 'on' $$;
CREATE POLICY system_job_mark_sent ON "announcements" FOR UPDATE
  USING (app_system_job() AND status = 'published') WITH CHECK (app_system_job());
CREATE POLICY system_job_read ON "marketing_consents" FOR SELECT USING (app_system_job());

-- The system admin reads delivery recipients for an announcement: active members of any
-- organization, already open in admin mode (memberships platform_admin_read).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT EXECUTE ON FUNCTION app_system_job() TO manorg_app;
    REVOKE DELETE ON TABLE "announcements", "announcement_receipts", "marketing_consents",
      "plans", "subscriptions" FROM manorg_app;
  END IF;
END $$;
