-- Decided 2026-12-24 (owner): when a person approves a transfer, the bank message that was
-- waiting for it is linked to it. linked_by is that person. Additive: one nullable column.
ALTER TABLE "bank_sms_messages" ADD COLUMN "linked_by" UUID;
