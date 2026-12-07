-- Decided 2026-12-08 (owner): the ManOrg MCP connector. ChatGPT and Claude connect to an
-- organization with "Sign in with HAYDAR" (OAuth 2.1 with PKCE and dynamic client registration).
-- A connection is an agent key of kind 'oauth', so every rule for API keys applies to it (read or
-- read-and-write, areas, never delete, rate limit, audit, revoke). Adds only: new nullable columns
-- or columns with defaults, and two new tables.

-- AlterTable
ALTER TABLE "agent_keys" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'key';
ALTER TABLE "agent_keys" ADD COLUMN "client_id" UUID;
ALTER TABLE "agent_keys" ADD COLUMN "refresh_hash" TEXT;
ALTER TABLE "agent_keys" ADD COLUMN "refresh_expires_at" TIMESTAMPTZ(3);

-- CreateTable: global, like users (an app registers before anyone connects it to an organization).
CREATE TABLE "oauth_clients" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "redirect_uris" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "token_endpoint_auth_method" TEXT NOT NULL DEFAULT 'none',
    "client_secret_hash" TEXT,
    "client_uri" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable: per organization, with row-level security.
CREATE TABLE "oauth_codes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "redirect_uri" TEXT NOT NULL,
    "code_challenge" TEXT NOT NULL,
    "access" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "resource" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agent_keys_refresh_hash_key" ON "agent_keys"("refresh_hash");
CREATE UNIQUE INDEX "oauth_codes_code_hash_key" ON "oauth_codes"("code_hash");
CREATE INDEX "oauth_codes_organization_id_idx" ON "oauth_codes"("organization_id");

-- AddForeignKey
ALTER TABLE "agent_keys" ADD CONSTRAINT "agent_keys_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "oauth_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "oauth_codes" ADD CONSTRAINT "oauth_codes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "oauth_codes" ADD CONSTRAINT "oauth_codes_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "oauth_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "oauth_codes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "oauth_codes" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "oauth_codes"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "oauth_clients" TO manorg_app;
    GRANT SELECT, INSERT, UPDATE ON "oauth_codes" TO manorg_app;
  END IF;
END $$;
