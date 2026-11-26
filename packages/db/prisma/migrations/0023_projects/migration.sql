-- Projects: what ENMO is doing for a client, from the offer to support, or month by month. Project is
-- one engagement; ProjectNote its notes and history; TeamTask.projectId links a team task to it.
-- Additive: one nullable column on TeamTask, the rest is new.
-- Rollback: ALTER TABLE "TeamTask" DROP COLUMN "projectId"; DROP TABLE "ProjectNote"; DROP TABLE "Project";
--   DROP TYPE "ProjectHealth"; DROP TYPE "ProjectStatus"; DROP TYPE "ProjectTrack";

-- CreateEnum
CREATE TYPE "ProjectTrack" AS ENUM ('SYSTEM', 'MONTHLY');

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('RUNNING', 'WAITING_START', 'WAITING_CLIENT', 'PAUSED', 'DONE');

-- CreateEnum
CREATE TYPE "ProjectHealth" AS ENUM ('GOOD', 'ATTENTION', 'AT_RISK');

-- AlterTable
ALTER TABLE "TeamTask" ADD COLUMN     "projectId" TEXT;

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "track" "ProjectTrack" NOT NULL DEFAULT 'SYSTEM',
    "stage" TEXT NOT NULL,
    "status" "ProjectStatus" NOT NULL DEFAULT 'WAITING_START',
    "health" "ProjectHealth" NOT NULL DEFAULT 'GOOD',
    "clientId" TEXT,
    "clientName" TEXT NOT NULL DEFAULT '',
    "ownerId" TEXT,
    "nextStep" TEXT NOT NULL DEFAULT '',
    "nextDate" DATE,
    "dueDate" DATE,
    "startDate" DATE,
    "contactName" TEXT NOT NULL DEFAULT '',
    "contactPhone" TEXT NOT NULL DEFAULT '',
    "contactEmail" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectNote" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "actorId" TEXT,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Project_number_key" ON "Project"("number");

-- CreateIndex
CREATE INDEX "Project_archivedAt_track_stage_idx" ON "Project"("archivedAt", "track", "stage");

-- CreateIndex
CREATE INDEX "Project_clientId_idx" ON "Project"("clientId");

-- CreateIndex
CREATE INDEX "ProjectNote_projectId_createdAt_idx" ON "ProjectNote"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "TeamTask_projectId_idx" ON "TeamTask"("projectId");

-- AddForeignKey
ALTER TABLE "TeamTask" ADD CONSTRAINT "TeamTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectNote" ADD CONSTRAINT "ProjectNote_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectNote" ADD CONSTRAINT "ProjectNote_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

