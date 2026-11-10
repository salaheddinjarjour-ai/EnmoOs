-- Conversations and quick images (docs/plans/2026-11-05-gitnexus-plan-enmo-full-experience-integration.md,
-- milestone 3). Additive: no existing row changes meaning.
--   ChatThread.kind         CAMPAIGN on every existing thread (the default); QUICK for a conversation
--                           with no campaign: one picture, or a question about the client.
--   ChatThread.campaignId   now nullable, because a quick conversation has no campaign. Every
--                           existing thread keeps its campaign, and the rule below keeps it required
--                           on a campaign's chat.
--   ChatThread.clientId     the client of a quick conversation. A campaign's chat still reads its
--                           client from the campaign, so nothing is copied and nothing can drift.
--   ChatThread.title, createdById   a quick conversation's name and who started it.
--   Asset.threadId          the conversation a STANDALONE picture was made in.
--   ImageRequest            one picture asked for in a conversation, from the words typed to the
--                           stored file.
--   AssetRole + STANDALONE; MessageKind + IMAGE, INTENT, MOVED, ANSWER.
-- Rollback (PostgreSQL cannot drop an enum value; the unused values are harmless and stay).
-- Stop the workers first, so no image.render or manager.answer job runs against dropped tables;
-- jobs left in the queue then find no row and do nothing. The pictures' files stay in storage
-- under quick/<clientId>/ and can be removed by hand.
--   DELETE FROM "Asset" WHERE "role" = 'STANDALONE';
--   DELETE FROM "ChatThread" WHERE "kind" = 'QUICK';
--   DROP TABLE "ImageRequest";
--   ALTER TABLE "Asset" DROP CONSTRAINT "Asset_threadId_fkey";
--   DROP INDEX "Asset_threadId_createdAt_idx";
--   ALTER TABLE "Asset" DROP COLUMN "threadId";
--   ALTER TABLE "ChatThread" DROP CONSTRAINT "ChatThread_kind_owner_check",
--     DROP CONSTRAINT "ChatThread_clientId_fkey", DROP CONSTRAINT "ChatThread_createdById_fkey";
--   DROP INDEX "ChatThread_clientId_createdAt_idx";
--   ALTER TABLE "ChatThread" DROP COLUMN "clientId", DROP COLUMN "createdById", DROP COLUMN "kind",
--     DROP COLUMN "title", ALTER COLUMN "campaignId" SET NOT NULL;
--   DROP TYPE "ThreadKind";

-- CreateEnum
CREATE TYPE "ThreadKind" AS ENUM ('CAMPAIGN', 'QUICK');

-- AlterEnum
ALTER TYPE "AssetRole" ADD VALUE 'STANDALONE';

-- AlterEnum
ALTER TYPE "MessageKind" ADD VALUE 'IMAGE';
ALTER TYPE "MessageKind" ADD VALUE 'INTENT';
ALTER TYPE "MessageKind" ADD VALUE 'MOVED';
ALTER TYPE "MessageKind" ADD VALUE 'ANSWER';

-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "threadId" TEXT;

-- AlterTable
ALTER TABLE "ChatThread" ADD COLUMN     "clientId" TEXT,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "kind" "ThreadKind" NOT NULL DEFAULT 'CAMPAIGN',
ADD COLUMN     "title" TEXT,
ALTER COLUMN "campaignId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ImageRequest" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "request" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "negativePrompt" TEXT NOT NULL,
    "aspectRatio" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "provider" TEXT NOT NULL,
    "providerModel" TEXT,
    "providerJobId" TEXT,
    "error" TEXT,
    "parentAssetId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "assetId" TEXT,
    "messageId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImageRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ImageRequest_assetId_key" ON "ImageRequest"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "ImageRequest_messageId_key" ON "ImageRequest"("messageId");

-- CreateIndex
CREATE INDEX "ImageRequest_threadId_createdAt_idx" ON "ImageRequest"("threadId", "createdAt");

-- CreateIndex
CREATE INDEX "ImageRequest_status_updatedAt_idx" ON "ImageRequest"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "ImageRequest_createdById_createdAt_idx" ON "ImageRequest"("createdById", "createdAt");

-- CreateIndex
CREATE INDEX "Asset_threadId_createdAt_idx" ON "Asset"("threadId", "createdAt");

-- CreateIndex
CREATE INDEX "ChatThread_clientId_createdAt_idx" ON "ChatThread"("clientId", "createdAt");

-- AddForeignKey
ALTER TABLE "ChatThread" ADD CONSTRAINT "ChatThread_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatThread" ADD CONSTRAINT "ChatThread_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "ChatThread"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImageRequest" ADD CONSTRAINT "ImageRequest_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "ChatThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImageRequest" ADD CONSTRAINT "ImageRequest_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImageRequest" ADD CONSTRAINT "ImageRequest_parentAssetId_fkey" FOREIGN KEY ("parentAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImageRequest" ADD CONSTRAINT "ImageRequest_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImageRequest" ADD CONSTRAINT "ImageRequest_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A campaign's chat has its campaign; a quick conversation has its client. Prisma has no way to
-- say this, so the database does.
ALTER TABLE "ChatThread" ADD CONSTRAINT "ChatThread_kind_owner_check" CHECK (
  ("kind" = 'CAMPAIGN' AND "campaignId" IS NOT NULL)
  OR ("kind" = 'QUICK' AND "clientId" IS NOT NULL AND "campaignId" IS NULL)
);
