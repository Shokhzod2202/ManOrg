-- Decided 2026-12-08 (owner): a store's page per supplier: starred products, chat, shared documents
-- and business-detail change requests. Additive only; nothing here is ever deleted.
-- AlterTable
ALTER TABLE "contractor_links" ADD COLUMN     "buyer_details" JSONB;

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "business_number" TEXT,
ADD COLUMN     "invoice_email" TEXT,
ADD COLUMN     "representative" TEXT;

-- CreateTable
CREATE TABLE "product_stars" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "starred" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_stars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "contractor_org_id" UUID NOT NULL,
    "sender_org_id" UUID NOT NULL,
    "sender_user_id" UUID NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "image_key" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_chat_reads" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "partner_org_id" UUID NOT NULL,
    "last_read_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "partner_chat_reads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "valid_until" DATE,
    "archived_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "org_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_detail_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "contractor_org_id" UUID NOT NULL,
    "details" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "note" TEXT,
    "requested_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_detail_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_stars_organization_id_product_id_key" ON "product_stars"("organization_id", "product_id");

-- CreateIndex
CREATE INDEX "partner_messages_organization_id_contractor_org_id_created__idx" ON "partner_messages"("organization_id", "contractor_org_id", "created_at");

-- CreateIndex
CREATE INDEX "partner_messages_contractor_org_id_organization_id_created__idx" ON "partner_messages"("contractor_org_id", "organization_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "partner_chat_reads_organization_id_partner_org_id_key" ON "partner_chat_reads"("organization_id", "partner_org_id");

-- CreateIndex
CREATE INDEX "org_documents_organization_id_archived_at_idx" ON "org_documents"("organization_id", "archived_at");

-- CreateIndex
CREATE INDEX "partner_detail_changes_organization_id_contractor_org_id_st_idx" ON "partner_detail_changes"("organization_id", "contractor_org_id", "status");

-- CreateIndex
CREATE INDEX "partner_detail_changes_contractor_org_id_status_idx" ON "partner_detail_changes"("contractor_org_id", "status");

-- AddForeignKey
ALTER TABLE "product_stars" ADD CONSTRAINT "product_stars_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_stars" ADD CONSTRAINT "product_stars_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_messages" ADD CONSTRAINT "partner_messages_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_messages" ADD CONSTRAINT "partner_messages_contractor_org_id_fkey" FOREIGN KEY ("contractor_org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_chat_reads" ADD CONSTRAINT "partner_chat_reads_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_documents" ADD CONSTRAINT "org_documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_detail_changes" ADD CONSTRAINT "partner_detail_changes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_detail_changes" ADD CONSTRAINT "partner_detail_changes_contractor_org_id_fkey" FOREIGN KEY ("contractor_org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "partner_messages" ADD CONSTRAINT "partner_messages_sender_check"
  CHECK ("sender_org_id" IN ("organization_id", "contractor_org_id"));
ALTER TABLE "partner_messages" ADD CONSTRAINT "partner_messages_content_check"
  CHECK ("body" <> '' OR "image_key" IS NOT NULL);
ALTER TABLE "org_documents" ADD CONSTRAINT "org_documents_kind_check"
  CHECK ("kind" IN ('business_registration', 'halal_certificate', 'other'));
ALTER TABLE "partner_detail_changes" ADD CONSTRAINT "partner_detail_changes_status_check"
  CHECK ("status" IN ('pending', 'accepted', 'rejected'));

-- Row-level security (CLAUDE.md rule 1). Own rows only, except chat and change requests, which
-- belong to both the seller and the buyer, like orders.
ALTER TABLE "product_stars" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_stars" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "product_stars"
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());

ALTER TABLE "partner_chat_reads" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "partner_chat_reads" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "partner_chat_reads"
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());

ALTER TABLE "org_documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "org_documents" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "org_documents"
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());

ALTER TABLE "partner_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "partner_messages" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "partner_messages"
  USING (organization_id = app_current_org() OR contractor_org_id = app_current_org())
  WITH CHECK (organization_id = app_current_org() OR contractor_org_id = app_current_org());

ALTER TABLE "partner_detail_changes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "partner_detail_changes" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "partner_detail_changes"
  USING (organization_id = app_current_org() OR contractor_org_id = app_current_org())
  WITH CHECK (organization_id = app_current_org() OR contractor_org_id = app_current_org());
