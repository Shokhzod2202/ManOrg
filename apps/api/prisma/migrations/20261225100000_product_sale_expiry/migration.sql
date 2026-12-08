-- Decided 2026-12-08 (owner): products show an expiry date and can be on sale. Additive only.

-- AlterTable
ALTER TABLE "products" ADD COLUMN "expiry_date" DATE;

-- CreateTable
CREATE TABLE "product_sales" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sale_price" INTEGER NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_sales_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_sales_sale_price_check" CHECK ("sale_price" >= 0)
);

-- CreateIndex
CREATE INDEX "product_sales_organization_id_product_id_starts_at_idx" ON "product_sales"("organization_id", "product_id", "starts_at");

-- AddForeignKey
ALTER TABLE "product_sales" ADD CONSTRAINT "product_sales_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_sales" ADD CONSTRAINT "product_sales_product_id_organization_id_fkey" FOREIGN KEY ("product_id", "organization_id") REFERENCES "products"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (CLAUDE.md rule 1).
ALTER TABLE "product_sales" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_sales" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "product_sales"
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());
