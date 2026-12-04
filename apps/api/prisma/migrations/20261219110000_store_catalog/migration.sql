-- Store platform M1 (decided 2026-12-04, docs/STORE-PLATFORM.md): product fields for stores and
-- distributors, barcodes, named price tiers, and organization contact details. Adds only.

-- CreateEnum
CREATE TYPE "halal_status" AS ENUM ('halal', 'not_halal', 'unknown');

-- AlterTable
ALTER TABLE "contractor_links" ADD COLUMN     "price_tier_id" UUID;

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "address" TEXT,
ADD COLUMN     "contact_email" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "directory_listed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "phone" TEXT;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "halal_cert_no" TEXT,
ADD COLUMN     "halal_cert_until" DATE,
ADD COLUMN     "halal_status" "halal_status" NOT NULL DEFAULT 'unknown',
ADD COLUMN     "hidden" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pack_quantity" DECIMAL(12,3),
ADD COLUMN     "pack_unit" "pack_unit",
ADD COLUMN     "product_code" TEXT,
ADD COLUMN     "shelf_life_days" INTEGER,
ALTER COLUMN "image_url" SET DEFAULT '',
ALTER COLUMN "minutes_per_10" SET DEFAULT 1;

-- CreateTable
CREATE TABLE "product_barcodes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "barcode" TEXT NOT NULL,
    "units_per_scan" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_barcodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_tiers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "deleted_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_tiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_tier_prices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "tier_id" UUID NOT NULL,
    "unit_price" INTEGER,
    "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_tier_prices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_barcodes_organization_id_product_id_idx" ON "product_barcodes"("organization_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_barcodes_organization_id_barcode_key" ON "product_barcodes"("organization_id", "barcode");

-- CreateIndex
CREATE INDEX "price_tiers_organization_id_idx" ON "price_tiers"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "price_tiers_id_organization_id_key" ON "price_tiers"("id", "organization_id");

-- CreateIndex
CREATE INDEX "product_tier_prices_organization_id_product_id_tier_id_effe_idx" ON "product_tier_prices"("organization_id", "product_id", "tier_id", "effective_from");

-- AddForeignKey
ALTER TABLE "contractor_links" ADD CONSTRAINT "contractor_links_price_tier_id_organization_id_fkey" FOREIGN KEY ("price_tier_id", "organization_id") REFERENCES "price_tiers"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_barcodes" ADD CONSTRAINT "product_barcodes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_barcodes" ADD CONSTRAINT "product_barcodes_product_id_organization_id_fkey" FOREIGN KEY ("product_id", "organization_id") REFERENCES "products"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_tiers" ADD CONSTRAINT "price_tiers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_tier_prices" ADD CONSTRAINT "product_tier_prices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_tier_prices" ADD CONSTRAINT "product_tier_prices_product_id_organization_id_fkey" FOREIGN KEY ("product_id", "organization_id") REFERENCES "products"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_tier_prices" ADD CONSTRAINT "product_tier_prices_tier_id_organization_id_fkey" FOREIGN KEY ("tier_id", "organization_id") REFERENCES "price_tiers"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A product code is unique among an organization's live products.
CREATE UNIQUE INDEX "products_org_product_code_key" ON "products" ("organization_id", "product_code")
  WHERE "product_code" IS NOT NULL AND "deleted_at" IS NULL;

-- Row-level security (CLAUDE.md rule 1).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['product_barcodes', 'price_tiers', 'product_tier_prices'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org())',
      t);
  END LOOP;
END $$;
