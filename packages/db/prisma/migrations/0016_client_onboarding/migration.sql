-- Client onboarding (docs/ROADMAP_2026-10.md, item 2). Additive only: one enum and one table.
-- An OnboardingProposal is what the Manager proposed for a client's profile from its website and
-- shelf files, each field with its source, the questions it still has, and what a person accepted.
-- Rollback: DROP TABLE "OnboardingProposal"; DROP TYPE "OnboardingStatus";

-- CreateEnum
CREATE TYPE "OnboardingStatus" AS ENUM ('QUEUED', 'RUNNING', 'READY', 'FAILED', 'ACCEPTED', 'DISMISSED');

-- CreateTable
CREATE TABLE "OnboardingProposal" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "status" "OnboardingStatus" NOT NULL DEFAULT 'QUEUED',
    "trigger" TEXT NOT NULL,
    "sources" JSONB NOT NULL DEFAULT '[]',
    "sourceKey" TEXT NOT NULL DEFAULT '',
    "fields" JSONB,
    "skillFile" TEXT,
    "questions" JSONB NOT NULL DEFAULT '[]',
    "applied" JSONB,
    "error" TEXT,
    "agentRunId" TEXT,
    "createdById" TEXT,
    "acceptedById" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnboardingProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OnboardingProposal_clientId_createdAt_idx" ON "OnboardingProposal"("clientId", "createdAt");

-- AddForeignKey
ALTER TABLE "OnboardingProposal" ADD CONSTRAINT "OnboardingProposal_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingProposal" ADD CONSTRAINT "OnboardingProposal_agentRunId_fkey" FOREIGN KEY ("agentRunId") REFERENCES "AgentRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingProposal" ADD CONSTRAINT "OnboardingProposal_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingProposal" ADD CONSTRAINT "OnboardingProposal_acceptedById_fkey" FOREIGN KEY ("acceptedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
