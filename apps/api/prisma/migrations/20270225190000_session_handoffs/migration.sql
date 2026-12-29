-- Decided 2026-12-29 (issue 140): the store app and the Bakery app keep separate sign-ins, so opening
-- one from the other carries a one-time code instead of asking for the password again. Only its hash
-- is stored; it works once, for a minute. Additive: one new table.
CREATE TABLE "session_handoffs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_handoffs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "session_handoffs_code_hash_key" ON "session_handoffs"("code_hash");
CREATE INDEX "session_handoffs_user_id_idx" ON "session_handoffs"("user_id");

ALTER TABLE "session_handoffs" ADD CONSTRAINT "session_handoffs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Account-level, like refresh tokens: no organization, so no tenant row-level security.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "session_handoffs" TO manorg_app;
  END IF;
END $$;
