-- Decided 2026-12-26 (owner): stores have two roles above staff, Admin and Manager. A manager is a
-- staff membership (role stays 'employee') marked here, so a check that does not know the mark
-- gives staff access, never admin access. Additive: two new columns, off for everyone.
ALTER TABLE "memberships" ADD COLUMN "manager" BOOLEAN NOT NULL DEFAULT false;
-- An emailed invite can bring someone in as a manager.
ALTER TABLE "organization_invites" ADD COLUMN "manager" BOOLEAN NOT NULL DEFAULT false;
