-- The publishing plan (docs/plans/2026-11-05-gitnexus-plan-enmo-full-experience-integration.md,
-- milestone 7). One new table, one enum and one client setting; nothing existing changes meaning.
--   ScheduleProposal         a time suggested for one platform of an approved post (by the
--                            Publisher, or a person who changed it), version by version; approving
--                            it makes the variant's PublishJob.
--   Client.scheduleApproval  a person approves each suggested time first; on for every client,
--                            existing ones included (owner decision, 2026-11-09).
-- Rollback:
--   DROP TABLE "ScheduleProposal";
--   DROP TYPE "ScheduleProposalStatus";
--   ALTER TABLE "Client" DROP COLUMN "scheduleApproval";

-- CreateEnum
CREATE TYPE "ScheduleProposalStatus" AS ENUM ('PROPOSED', 'APPROVED', 'SUPERSEDED');

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "scheduleApproval" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "ScheduleProposal" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "platform" "Platform" NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "ScheduleProposalStatus" NOT NULL DEFAULT 'PROPOSED',
    "slotStart" TIMESTAMP(3) NOT NULL,
    "timezone" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "confidence" "Confidence",
    "confidenceNote" TEXT,
    "round" INTEGER NOT NULL,
    "contentHash" TEXT,
    "createdById" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedBySetting" BOOLEAN NOT NULL DEFAULT false,
    "publishJobId" TEXT,
    "supersededReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduleProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleProposal_publishJobId_key" ON "ScheduleProposal"("publishJobId");

-- CreateIndex
CREATE INDEX "ScheduleProposal_clientId_status_slotStart_idx" ON "ScheduleProposal"("clientId", "status", "slotStart");

-- CreateIndex
CREATE INDEX "ScheduleProposal_postId_status_idx" ON "ScheduleProposal"("postId", "status");

-- CreateIndex
CREATE INDEX "ScheduleProposal_status_slotStart_idx" ON "ScheduleProposal"("status", "slotStart");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleProposal_variantId_version_key" ON "ScheduleProposal"("variantId", "version");

-- AddForeignKey
ALTER TABLE "ScheduleProposal" ADD CONSTRAINT "ScheduleProposal_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleProposal" ADD CONSTRAINT "ScheduleProposal_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "PostVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleProposal" ADD CONSTRAINT "ScheduleProposal_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleProposal" ADD CONSTRAINT "ScheduleProposal_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleProposal" ADD CONSTRAINT "ScheduleProposal_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleProposal" ADD CONSTRAINT "ScheduleProposal_publishJobId_fkey" FOREIGN KEY ("publishJobId") REFERENCES "PublishJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

