-- Decided 2026-12-03: Telegram groups and topics for contractor orders and delivery posts. Adds only.
-- CreateTable
CREATE TABLE "telegram_chat_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "contractor_org_id" UUID,
    "chat_id" BIGINT NOT NULL,
    "thread_id" INTEGER,
    "title" TEXT,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "linked_by" UUID NOT NULL,
    "linked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnected_at" TIMESTAMPTZ(3),
    "disconnected_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_chat_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telegram_chat_codes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "contractor_org_id" UUID,
    "code_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_chat_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telegram_order_drafts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "contractor_org_id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "chat_id" BIGINT NOT NULL,
    "message_id" INTEGER,
    "delivery_date" DATE NOT NULL,
    "lines" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "order_id" UUID,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_order_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telegram_chat_posts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "delivery_id" UUID,
    "event" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "sent_at" TIMESTAMPTZ(3),
    "failed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_chat_posts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "telegram_chat_links_organization_id_chat_id_idx" ON "telegram_chat_links"("organization_id", "chat_id");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_chat_codes_code_hash_key" ON "telegram_chat_codes"("code_hash");

-- CreateIndex
CREATE INDEX "telegram_chat_codes_organization_id_idx" ON "telegram_chat_codes"("organization_id");

-- CreateIndex
CREATE INDEX "telegram_order_drafts_organization_id_idx" ON "telegram_order_drafts"("organization_id");

-- CreateIndex
CREATE INDEX "telegram_chat_posts_organization_id_sent_at_idx" ON "telegram_chat_posts"("organization_id", "sent_at");

-- AddForeignKey
ALTER TABLE "telegram_chat_links" ADD CONSTRAINT "telegram_chat_links_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telegram_chat_codes" ADD CONSTRAINT "telegram_chat_codes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telegram_order_drafts" ADD CONSTRAINT "telegram_order_drafts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telegram_chat_posts" ADD CONSTRAINT "telegram_chat_posts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "telegram_chat_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_chat_links" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "telegram_chat_links"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

ALTER TABLE "telegram_chat_codes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_chat_codes" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "telegram_chat_codes"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

ALTER TABLE "telegram_order_drafts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_order_drafts" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "telegram_order_drafts"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

ALTER TABLE "telegram_chat_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_chat_posts" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "telegram_chat_posts"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='manorg_app') THEN
  GRANT SELECT, INSERT, UPDATE ON "telegram_chat_links", "telegram_chat_codes", "telegram_order_drafts", "telegram_chat_posts" TO manorg_app;
END IF; END $$;
