-- One task per position within a board column. Task moves serialise on the
-- project row, so a duplicate would indicate a bug; the constraint turns it
-- into a 409 instead of silently ambiguous ordering. The column keeps its
-- COLLATE "C" from the initial migration, so the index orders bytewise too.

-- DropIndex
DROP INDEX "Task_projectId_status_position_idx";

-- CreateIndex
CREATE UNIQUE INDEX "Task_projectId_status_position_key" ON "Task"("projectId", "status", "position");
