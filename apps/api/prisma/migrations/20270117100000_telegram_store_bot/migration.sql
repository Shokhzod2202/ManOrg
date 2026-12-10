-- Decided 2026-12-10 (Shokhzod): stores, distributors and clients get Telegram notices from a
-- second bot (@Haydar_store_bot). Additive only; the bakery bot's tables are not changed.
-- Account-level, like telegram_links: no organization_id. A person has the same private chat id
-- with both bots, so the store bot keeps its own table instead of reusing telegram_links.

CREATE TABLE "telegram_store_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "chat_id" BIGINT NOT NULL,
    "username" TEXT,
    "linked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "telegram_store_links_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "telegram_store_links_user_id_key" ON "telegram_store_links"("user_id");
CREATE UNIQUE INDEX "telegram_store_links_chat_id_key" ON "telegram_store_links"("chat_id");
ALTER TABLE "telegram_store_links" ADD CONSTRAINT "telegram_store_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Which bot a one-time start code is for; every existing code is the bakery bot's.
ALTER TABLE "telegram_link_codes" ADD COLUMN "bot" TEXT NOT NULL DEFAULT 'bakery';
ALTER TABLE "telegram_link_codes" ADD CONSTRAINT "telegram_link_codes_bot_check" CHECK ("bot" IN ('bakery', 'store'));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "telegram_store_links" TO manorg_app;
  END IF;
END $$;
