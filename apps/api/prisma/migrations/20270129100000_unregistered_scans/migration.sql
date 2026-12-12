-- Decided 2026-12-12 (owner): a barcode a shopper scans in the client app that matches no product
-- of the store is reported to the store's admins, with a photo of the barcode and what the scan
-- read. Additive: two new tables.

CREATE TABLE "unregistered_scans" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "scan_count" INTEGER NOT NULL DEFAULT 1,
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_read" JSONB NOT NULL,
    "photo_keys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "last_user_id" UUID,
    "product_id" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "resolved_by" UUID,
    "round" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "unregistered_scans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "unregistered_scans_status_check"
      CHECK ("status" IN ('open', 'registered', 'dismissed'))
);

CREATE UNIQUE INDEX "unregistered_scans_organization_id_code_key"
  ON "unregistered_scans" ("organization_id", "code");
CREATE INDEX "unregistered_scans_organization_id_status_last_seen_at_idx"
  ON "unregistered_scans" ("organization_id", "status", "last_seen_at");

ALTER TABLE "unregistered_scans" ADD CONSTRAINT "unregistered_scans_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "unregistered_scan_sightings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "unregistered_scan_sightings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "unregistered_scan_sightings_source_check"
      CHECK ("source" IN ('camera', 'typed', 'app'))
);

CREATE INDEX "unregistered_scan_sightings_organization_id_user_id_at_idx"
  ON "unregistered_scan_sightings" ("organization_id", "user_id", "at");
CREATE INDEX "unregistered_scan_sightings_report_id_at_idx"
  ON "unregistered_scan_sightings" ("report_id", "at");

ALTER TABLE "unregistered_scan_sightings" ADD CONSTRAINT "unregistered_scan_sightings_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "unregistered_scan_sightings" ADD CONSTRAINT "unregistered_scan_sightings_report_id_fkey"
  FOREIGN KEY ("report_id") REFERENCES "unregistered_scans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "unregistered_scans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "unregistered_scans" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "unregistered_scans"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

ALTER TABLE "unregistered_scan_sightings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "unregistered_scan_sightings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "unregistered_scan_sightings"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

-- Sightings older than 90 days are removed by the retention job; reports are never deleted.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "unregistered_scans" TO manorg_app;
    REVOKE DELETE ON "unregistered_scans" FROM manorg_app;
    GRANT SELECT, INSERT, DELETE ON "unregistered_scan_sightings" TO manorg_app;
    REVOKE UPDATE ON "unregistered_scan_sightings" FROM manorg_app;
  END IF;
END $$;
