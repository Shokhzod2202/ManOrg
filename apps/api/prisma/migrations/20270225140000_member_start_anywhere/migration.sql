-- Decided 2026-12-26 (owner): a store's admin chooses who may start a shift away from the store.
-- Empty means the role's own rule: managers anywhere, staff only at the store. Additive.
ALTER TABLE "memberships" ADD COLUMN "start_anywhere" BOOLEAN;
