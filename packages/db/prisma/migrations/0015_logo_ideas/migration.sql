-- CreateTable
CREATE TABLE "LogoSet" (
    "id" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "about" TEXT NOT NULL DEFAULT '',
    "style" TEXT NOT NULL DEFAULT '',
    "error" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LogoSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LogoIdea" (
    "id" TEXT NOT NULL,
    "setId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "concept" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "provider" TEXT NOT NULL,
    "providerModel" TEXT,
    "providerJobId" TEXT,
    "storageKey" TEXT,
    "url" TEXT,
    "mimeType" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LogoIdea_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LogoSet_createdAt_idx" ON "LogoSet"("createdAt");

-- CreateIndex
CREATE INDEX "LogoIdea_status_idx" ON "LogoIdea"("status");

-- CreateIndex
CREATE UNIQUE INDEX "LogoIdea_setId_position_key" ON "LogoIdea"("setId", "position");

-- AddForeignKey
ALTER TABLE "LogoSet" ADD CONSTRAINT "LogoSet_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LogoIdea" ADD CONSTRAINT "LogoIdea_setId_fkey" FOREIGN KEY ("setId") REFERENCES "LogoSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
