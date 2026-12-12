-- Decided 2026-12-11 (owner): one Telegram chat may serve more than one Haydar account on the store
-- bot (for example a person's client account and their store admin account), so connecting one no
-- longer disconnects the other. Each account still has at most one chat.
-- Purely additive: a new table without the one-account-per-chat rule, filled with a copy of every
-- existing link. telegram_store_links and its indexes stay as they are, unused, so a rollback
-- still finds its rows. Account-level, like telegram_store_links: no organization_id.

CREATE TABLE "telegram_store_chat_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "chat_id" BIGINT NOT NULL,
    "username" TEXT,
    "linked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "telegram_store_chat_links_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "telegram_store_chat_links_user_id_key" ON "telegram_store_chat_links"("user_id");
CREATE INDEX "telegram_store_chat_links_chat_id_idx" ON "telegram_store_chat_links"("chat_id");
ALTER TABLE "telegram_store_chat_links" ADD CONSTRAINT "telegram_store_chat_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Everyone connected today stays connected.
INSERT INTO "telegram_store_chat_links" ("id", "user_id", "chat_id", "username", "linked_at", "created_at", "updated_at")
SELECT "id", "user_id", "chat_id", "username", "linked_at", "created_at", "updated_at"
FROM "telegram_store_links";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "telegram_store_chat_links" TO manorg_app;
  END IF;
END $$;
