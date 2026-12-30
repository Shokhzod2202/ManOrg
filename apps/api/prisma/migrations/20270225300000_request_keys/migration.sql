-- Decided 2026-12-29 (owner, native apps plan): a stock change made without a signal is sent when it
-- returns, and a phone cannot know whether a try that broke off arrived. Each change carries a key;
-- the second time the same key comes, the first answer is given again and nothing is counted twice.
-- Additive: one new table.
CREATE TABLE "request_keys" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "body_hash" TEXT NOT NULL,
    "response" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "request_keys_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "request_keys_organization_id_user_id_key_key"
  ON "request_keys" ("organization_id", "user_id", "key");
ALTER TABLE "request_keys" ADD CONSTRAINT "request_keys_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "request_keys" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "request_keys" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "request_keys"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT ON "request_keys" TO manorg_app;
    REVOKE UPDATE, DELETE ON "request_keys" FROM manorg_app;
    -- The answer is written once the change is done, in the same transaction.
    GRANT UPDATE ("response") ON "request_keys" TO manorg_app;
  END IF;
END $$;
