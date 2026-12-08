-- Decided 2026-12-08 (owner): one ChatGPT or Claude connection for several businesses.
-- Additive only: a new account-level table and a new column with a default.

-- The businesses ticked on the consent screen; empty for a one-business sign-in.
ALTER TABLE "oauth_codes" ADD COLUMN "organization_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];

-- A linked connection: one sign-in that holds one connection (agent_keys row, kind 'oauth') in
-- each business. Account-level, like refresh_tokens: it names the owner's businesses but holds no
-- business data; each business's own connection row stays under that business's row-level
-- security and can be removed there on its own.
CREATE TABLE "agent_connections" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "members" JSONB NOT NULL DEFAULT '[]',
    "access" TEXT NOT NULL,
    "refresh_hash" TEXT,
    "refresh_expires_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_connections_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "agent_connections_refresh_hash_key" ON "agent_connections"("refresh_hash");
CREATE INDEX "agent_connections_user_id_idx" ON "agent_connections"("user_id");

ALTER TABLE "agent_connections" ADD CONSTRAINT "agent_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "agent_connections" ADD CONSTRAINT "agent_connections_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "oauth_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "agent_connections" TO manorg_app;
  END IF;
END $$;
