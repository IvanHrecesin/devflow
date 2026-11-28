-- Dashboard throughput reads tasks created / completed in a date range per
-- workspace; these indexes keep those range scans off the whole table.

-- CreateIndex
CREATE INDEX "Task_workspaceId_createdAt_idx" ON "Task"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "Task_workspaceId_completedAt_idx" ON "Task"("workspaceId", "completedAt");
