-- Groups the copy events of one action, like applying placements, so Undo
-- can take back exactly that action (issue 206, step 2b). Additive only: one
-- nullable column and its index.

-- AlterTable
ALTER TABLE "CopyEvent" ADD COLUMN "actionId" TEXT;

-- CreateIndex
CREATE INDEX "CopyEvent_actionId_idx" ON "CopyEvent"("actionId");
