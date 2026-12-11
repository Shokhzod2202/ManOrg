-- Decided 2026-12-10 (owner): distributors connect Telegram groups, topics and channels to the
-- store bot, for delivery confirmation posts and scheduled catalog posts. Additive only; every
-- existing connection stays the bakery bot's and keeps posting as before.

ALTER TABLE "telegram_chat_links" ADD COLUMN "bot" TEXT NOT NULL DEFAULT 'bakery';
ALTER TABLE "telegram_chat_links" ADD CONSTRAINT "telegram_chat_links_bot_check" CHECK ("bot" IN ('bakery', 'store'));
-- A channel only takes posts; a group or topic may also take orders (bakery bot).
ALTER TABLE "telegram_chat_links" ADD COLUMN "chat_kind" TEXT NOT NULL DEFAULT 'group';
ALTER TABLE "telegram_chat_links" ADD CONSTRAINT "telegram_chat_links_chat_kind_check" CHECK ("chat_kind" IN ('group', 'channel'));
-- Which delivery events are posted there; every one, as before, unless changed.
ALTER TABLE "telegram_chat_links" ADD COLUMN "delivery_events" TEXT[] NOT NULL DEFAULT ARRAY['delivery.completed', 'delivery.confirmed', 'delivery.change_requested', 'delivery.change_approved', 'delivery.change_rejected']::TEXT[];
ALTER TABLE "telegram_chat_links" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "telegram_chat_codes" ADD COLUMN "bot" TEXT NOT NULL DEFAULT 'bakery';
ALTER TABLE "telegram_chat_codes" ADD CONSTRAINT "telegram_chat_codes_bot_check" CHECK ("bot" IN ('bakery', 'store'));

-- A catalog post: pictures with names and prices (sent as albums), then the catalog link.
ALTER TABLE "telegram_chat_posts" ADD COLUMN "media" JSONB;
ALTER TABLE "telegram_chat_posts" ADD COLUMN "url" TEXT;

-- When the catalog is posted, and where. One schedule per organization.
CREATE TABLE "telegram_catalog_schedules" (
    "organization_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "link_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    "weekdays" SMALLINT[] NOT NULL DEFAULT ARRAY[]::SMALLINT[],
    "time" TEXT NOT NULL DEFAULT '09:00',
    "last_run_on" DATE,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "telegram_catalog_schedules_pkey" PRIMARY KEY ("organization_id"),
    CONSTRAINT "telegram_catalog_schedules_time_check" CHECK ("time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
ALTER TABLE "telegram_catalog_schedules" ADD CONSTRAINT "telegram_catalog_schedules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "telegram_catalog_schedules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_catalog_schedules" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "telegram_catalog_schedules"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "telegram_catalog_schedules" TO manorg_app;
  END IF;
END $$;
