-- Decided 2026-12-10 (owner): clients and stores text each other. One conversation per client and
-- store (client_chats, with how far each side has read) and its messages (client_messages,
-- never edited or deleted). Additive.
CREATE TABLE "client_chats" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "last_message_at" TIMESTAMPTZ(3),
    "last_preview" TEXT NOT NULL DEFAULT '',
    "last_from_client" BOOLEAN NOT NULL DEFAULT false,
    "client_read_at" TIMESTAMPTZ(3),
    "store_read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "client_chats_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "client_chats_organization_id_user_id_key"
  ON "client_chats"("organization_id", "user_id");
CREATE INDEX "client_chats_organization_id_last_message_at_idx"
  ON "client_chats"("organization_id", "last_message_at");
CREATE INDEX "client_chats_user_id_idx" ON "client_chats"("user_id");
ALTER TABLE "client_chats" ADD CONSTRAINT "client_chats_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "client_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "chat_id" UUID NOT NULL,
    "from_client" BOOLEAN NOT NULL,
    "sender_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "client_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "client_messages_body_check" CHECK (char_length(body) BETWEEN 1 AND 1000)
);
CREATE INDEX "client_messages_chat_id_created_at_idx" ON "client_messages"("chat_id", "created_at");
CREATE INDEX "client_messages_organization_id_idx" ON "client_messages"("organization_id");
ALTER TABLE "client_messages" ADD CONSTRAINT "client_messages_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "client_messages" ADD CONSTRAINT "client_messages_chat_id_fkey"
  FOREIGN KEY ("chat_id") REFERENCES "client_chats"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The store sees its own conversations; the client sees theirs.
ALTER TABLE "client_chats" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "client_chats" FORCE ROW LEVEL SECURITY;
CREATE POLICY store_or_client ON "client_chats"
  USING (organization_id = app_current_org() OR user_id = app_current_user())
  WITH CHECK (organization_id = app_current_org() OR user_id = app_current_user());
ALTER TABLE "client_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "client_messages" FORCE ROW LEVEL SECURITY;
CREATE POLICY store_or_client ON "client_messages"
  USING (organization_id = app_current_org() OR user_id = app_current_user())
  WITH CHECK (organization_id = app_current_org() OR user_id = app_current_user());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "client_chats" TO manorg_app;
    REVOKE DELETE ON "client_chats" FROM manorg_app;
    GRANT SELECT, INSERT ON "client_messages" TO manorg_app;
    REVOKE UPDATE, DELETE ON "client_messages" FROM manorg_app;
  END IF;
END $$;
