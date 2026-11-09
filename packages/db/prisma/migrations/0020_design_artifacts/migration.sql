-- Designs brought back from OpenDesign (docs/plans/2026-11-05-gitnexus-plan-enmo-full-experience-
-- integration.md, milestone 6). One new table and two enums; nothing existing changes.
--   DesignArtifact  a file someone brought in from a client's OpenDesign project: the exact bytes, copied
--                   to private storage and fingerprinted, then (for a picture or video) the asset
--                   version it became.
-- Rollback:
--   DROP TABLE "DesignArtifact";
--   DROP TYPE "DesignArtifactStatus";
--   DROP TYPE "DesignArtifactKind";

-- CreateEnum
CREATE TYPE "DesignArtifactKind" AS ENUM ('IMAGE', 'VIDEO', 'FILE');

-- CreateEnum
CREATE TYPE "DesignArtifactStatus" AS ENUM ('IMPORTING', 'STAGED', 'APPLIED', 'DISCARDED', 'FAILED');

-- CreateTable
CREATE TABLE "DesignArtifact" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "odPath" TEXT NOT NULL,
    "odModifiedAt" TIMESTAMP(3),
    "kind" "DesignArtifactKind" NOT NULL,
    "status" "DesignArtifactStatus" NOT NULL DEFAULT 'IMPORTING',
    "mimeType" TEXT,
    "bytes" INTEGER,
    "digest" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "durationSec" DOUBLE PRECISION,
    "storageKey" TEXT,
    "error" TEXT,
    "assetId" TEXT,
    "createdById" TEXT,
    "appliedById" TEXT,
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DesignArtifact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DesignArtifact_assetId_key" ON "DesignArtifact"("assetId");

-- CreateIndex
CREATE INDEX "DesignArtifact_clientId_createdAt_idx" ON "DesignArtifact"("clientId", "createdAt");

-- CreateIndex
CREATE INDEX "DesignArtifact_workspaceId_odPath_idx" ON "DesignArtifact"("workspaceId", "odPath");

-- CreateIndex
CREATE INDEX "DesignArtifact_status_updatedAt_idx" ON "DesignArtifact"("status", "updatedAt");

-- AddForeignKey
ALTER TABLE "DesignArtifact" ADD CONSTRAINT "DesignArtifact_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "DesignWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignArtifact" ADD CONSTRAINT "DesignArtifact_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignArtifact" ADD CONSTRAINT "DesignArtifact_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignArtifact" ADD CONSTRAINT "DesignArtifact_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignArtifact" ADD CONSTRAINT "DesignArtifact_appliedById_fkey" FOREIGN KEY ("appliedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

