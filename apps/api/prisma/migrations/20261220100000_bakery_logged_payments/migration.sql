-- F-001 PAY-9 to PAY-12 (decided 2026-12-05 by the owner): the bakery admin logs a payment and the
-- contractor admin confirms it. Only adds: a new type and column, and proof becomes optional
-- (a bakery-logged payment has none). Existing rows keep origin 'contractor' and their proof.

-- CreateEnum
CREATE TYPE "payment_origin" AS ENUM ('contractor', 'provider');

-- AlterTable
ALTER TABLE "payments" ADD COLUMN "origin" "payment_origin" NOT NULL DEFAULT 'contractor';
ALTER TABLE "payments" ALTER COLUMN "proof_key" DROP NOT NULL;
ALTER TABLE "payments" ALTER COLUMN "proof_type" DROP NOT NULL;
