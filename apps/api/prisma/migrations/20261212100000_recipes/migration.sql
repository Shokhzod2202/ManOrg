-- Decided 2026-11-30: recipes for products (ingredients, rules, steps with timers, photos and
-- videos) and recipe runs (people cooking, several at once). Add-only.
-- CreateTable
CREATE TABLE "recipes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "batch_yield" INTEGER,
    "ingredients" JSONB NOT NULL DEFAULT '[]',
    "rules" JSONB NOT NULL DEFAULT '[]',
    "steps" JSONB NOT NULL DEFAULT '[]',
    "media" JSONB NOT NULL DEFAULT '[]',
    "created_by" UUID NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recipes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "recipe_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "batches" DECIMAL(6,2) NOT NULL DEFAULT 1,
    "snapshot" JSONB NOT NULL,
    "step_index" INTEGER NOT NULL DEFAULT 0,
    "step_started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "timers" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'cooking',
    "finished_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recipe_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recipes_organization_id_product_id_idx" ON "recipes"("organization_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "recipes_id_organization_id_key" ON "recipes"("id", "organization_id");

-- CreateIndex
CREATE INDEX "recipe_runs_organization_id_employee_id_status_idx" ON "recipe_runs"("organization_id", "employee_id", "status");

-- AddForeignKey
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_product_id_organization_id_fkey" FOREIGN KEY ("product_id", "organization_id") REFERENCES "products"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_runs" ADD CONSTRAINT "recipe_runs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_runs" ADD CONSTRAINT "recipe_runs_recipe_id_organization_id_fkey" FOREIGN KEY ("recipe_id", "organization_id") REFERENCES "recipes"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row-level security: each organization sees only its own recipes and runs.
ALTER TABLE "recipes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recipes" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "recipes"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
ALTER TABLE "recipe_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recipe_runs" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "recipe_runs"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "recipes" TO manorg_app;
    GRANT SELECT, INSERT, UPDATE ON "recipe_runs" TO manorg_app;
  END IF;
END $$;
