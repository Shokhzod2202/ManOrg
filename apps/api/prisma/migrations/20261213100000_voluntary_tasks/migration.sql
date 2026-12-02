-- Decided 2026-12-02: voluntary tasks (an employee logs work they did on their own) and done
-- tasks looked up by the day they were finished. Adds only.

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "voluntary" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "tasks_organization_id_completed_at_idx" ON "tasks"("organization_id", "completed_at");
