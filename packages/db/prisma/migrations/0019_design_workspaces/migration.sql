-- Design workspaces (docs/plans/2026-11-05-gitnexus-plan-enmo-full-experience-integration.md,
-- milestone 5). Two new tables, nothing existing changes.
--   DesignWorkspace  one OpenDesign project per client, created by ENMO on the daemon; brandHash
--                    says which brand snapshot was last written into it.
--   DesignSession    one person's open workspace: the hand-over token and the scope cookie, both
--                    stored as sha256 hashes, never in clear; tied to the ENMO sign-in it came from.
-- Rollback:
--   DROP TABLE "DesignSession";
--   DROP TABLE "DesignWorkspace";

-- CreateTable
CREATE TABLE "DesignWorkspace" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "odProjectId" TEXT NOT NULL,
    "odProjectName" TEXT NOT NULL,
    "brandHash" TEXT NOT NULL,
    "brandSyncedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DesignWorkspace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignSession" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "enterTokenHash" TEXT,
    "enterExpiresAt" TIMESTAMP(3) NOT NULL,
    "cookieHash" TEXT,
    "admin" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "enteredAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DesignWorkspace_clientId_key" ON "DesignWorkspace"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "DesignWorkspace_odProjectId_key" ON "DesignWorkspace"("odProjectId");

-- CreateIndex
CREATE UNIQUE INDEX "DesignSession_enterTokenHash_key" ON "DesignSession"("enterTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "DesignSession_cookieHash_key" ON "DesignSession"("cookieHash");

-- CreateIndex
CREATE INDEX "DesignSession_userId_createdAt_idx" ON "DesignSession"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "DesignSession_sessionId_idx" ON "DesignSession"("sessionId");

-- CreateIndex
CREATE INDEX "DesignSession_expiresAt_idx" ON "DesignSession"("expiresAt");

-- AddForeignKey
ALTER TABLE "DesignWorkspace" ADD CONSTRAINT "DesignWorkspace_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignWorkspace" ADD CONSTRAINT "DesignWorkspace_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignSession" ADD CONSTRAINT "DesignSession_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "DesignWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignSession" ADD CONSTRAINT "DesignSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignSession" ADD CONSTRAINT "DesignSession_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

