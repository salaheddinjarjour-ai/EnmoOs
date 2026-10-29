-- Roadmap item 6, "Teach the team": the craft notes the team teaches the agents from the Team tab.
-- TeamUpload is one upload (a document or pasted text) with the Manager's proposals and what was
-- applied; TeamSkill is one version of a taught note (a house note's id as its key when it rewrites
-- one). Additive: nothing existing changes. Undo retires an upload's versions rather than deleting.
-- Rollback: DROP TABLE "TeamSkill"; DROP TABLE "TeamUpload";

-- CreateTable
CREATE TABLE "TeamUpload" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "characters" INTEGER NOT NULL DEFAULT 0,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "proposals" JSONB NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "routedClientId" TEXT,
    "routedSkillVersion" INTEGER,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMP(3),
    "undoneAt" TIMESTAMP(3),

    CONSTRAINT "TeamUpload_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamSkill" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "agent" "AgentName" NOT NULL,
    "actions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "uploadId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "TeamSkill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TeamUpload_createdAt_idx" ON "TeamUpload"("createdAt");

-- CreateIndex
CREATE INDEX "TeamSkill_status_key_idx" ON "TeamSkill"("status", "key");

-- CreateIndex
CREATE UNIQUE INDEX "TeamSkill_key_version_key" ON "TeamSkill"("key", "version");

-- AddForeignKey
ALTER TABLE "TeamUpload" ADD CONSTRAINT "TeamUpload_routedClientId_fkey" FOREIGN KEY ("routedClientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamUpload" ADD CONSTRAINT "TeamUpload_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamSkill" ADD CONSTRAINT "TeamSkill_uploadId_fkey" FOREIGN KEY ("uploadId") REFERENCES "TeamUpload"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamSkill" ADD CONSTRAINT "TeamSkill_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
