-- Decided 2026-12-18 (owner): the transfer speaker. A store page opened from a secret link with no
-- sign-in thanks each customer aloud when their bank transfer is received, and reads the store's
-- notices in between. Purely additive: one new table owned by the store (organization_id) with the
-- usual tenant row-level security. No existing column or row changes.

CREATE TABLE "transfer_speakers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "token" TEXT,
    "created_by" UUID NOT NULL,
    "notices" JSONB NOT NULL DEFAULT '[]',
    "notice_minutes" INTEGER NOT NULL DEFAULT 15,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transfer_speakers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "transfer_speakers_organization_id_key" ON "transfer_speakers"("organization_id");
CREATE UNIQUE INDEX "transfer_speakers_token_key" ON "transfer_speakers"("token");

ALTER TABLE "transfer_speakers" ADD CONSTRAINT "transfer_speakers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (CLAUDE.md rule 1).
ALTER TABLE "transfer_speakers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transfer_speakers" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "transfer_speakers" USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "transfer_speakers" TO manorg_app;
  END IF;
END $$;
