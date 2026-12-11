-- Decided 2026-12-10 (owner): each organization chooses who gets which notification: per type,
-- admins and employees, in the app and on Telegram, plus named people. Additive only.

CREATE TABLE "notification_settings" (
    "organization_id" UUID NOT NULL,
    "rules" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notification_settings_pkey" PRIMARY KEY ("organization_id")
);
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notification_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification_settings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "notification_settings"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

-- A notice switched off in the app but on for Telegram is still written, hidden from the inbox.
ALTER TABLE "notifications" ADD COLUMN "in_app" BOOLEAN NOT NULL DEFAULT true;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "notification_settings" TO manorg_app;
  END IF;
END $$;
