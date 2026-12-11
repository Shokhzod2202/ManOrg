-- Decided 2026-12-11 (owner): an owner can delete an organization. Nothing is removed: the row is
-- marked, hidden from search and closed to its members; the owner restores it within 30 days, and
-- the system admin can restore it at any time. Additive only.
ALTER TABLE "organizations" ADD COLUMN "deleted_at" TIMESTAMPTZ(3);
ALTER TABLE "organizations" ADD COLUMN "deleted_by" UUID;

-- Decided 2026-12-11 (owner): the system admin console reads activity, sales, smart defaults and
-- clients to support and secure organizations. Read only, only in platform-admin mode (see
-- app_platform_admin()); every look is written to platform_access_log by the API.
CREATE POLICY platform_admin_read ON "stock_movements" FOR SELECT USING (app_platform_admin());
CREATE POLICY platform_admin_read ON "user_habits" FOR SELECT USING (app_platform_admin());
CREATE POLICY platform_admin_read ON "store_clients" FOR SELECT USING (app_platform_admin());
CREATE POLICY platform_admin_read ON "client_purchases" FOR SELECT USING (app_platform_admin());
CREATE POLICY platform_admin_read ON "client_profiles" FOR SELECT USING (app_platform_admin());
CREATE POLICY platform_admin_read ON "audit_log" FOR SELECT USING (app_platform_admin());
CREATE POLICY platform_admin_read ON "orders" FOR SELECT USING (app_platform_admin());
CREATE POLICY platform_admin_read ON "refresh_tokens" FOR SELECT USING (app_platform_admin());

-- The system admin gives an account access to an organization again (after checking who they
-- are): it adds the membership.
CREATE POLICY platform_admin_create ON "memberships" FOR INSERT WITH CHECK (app_platform_admin());
