-- WhatsApp and several assignees: User.phone holds the person's WhatsApp number for the app's
-- "Send on WhatsApp" buttons; TeamTaskAssignee lets a team task be given to more than one person.
-- TeamTask.assigneeId stays, kept equal to the first assignee, so an older API still reads one.
-- Additive: one column with a default, one new table, filled from today's assigneeId.
-- Rollback: DROP TABLE "TeamTaskAssignee"; ALTER TABLE "User" DROP COLUMN "phone";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "phone" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "TeamTaskAssignee" (
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamTaskAssignee_pkey" PRIMARY KEY ("taskId","userId")
);

-- CreateIndex
CREATE INDEX "TeamTaskAssignee_userId_idx" ON "TeamTaskAssignee"("userId");

-- AddForeignKey
ALTER TABLE "TeamTaskAssignee" ADD CONSTRAINT "TeamTaskAssignee_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "TeamTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamTaskAssignee" ADD CONSTRAINT "TeamTaskAssignee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Today's one assignee per task becomes its first.
INSERT INTO "TeamTaskAssignee" ("taskId", "userId", "position")
SELECT "id", "assigneeId", 0 FROM "TeamTask" WHERE "assigneeId" IS NOT NULL;
