-- Client projects per person: an Editor sees every client project (ALL, as before) or only their
-- own (CHOSEN): the ones they start and the ones an admin gives them, one ClientMember row each.
-- Admins and managers always see all of them. Additive: every existing person and invite stays ALL,
-- and each client project counts as its creator's own.
-- Rollback: DROP TABLE "ClientMember"; ALTER TABLE "Invite" DROP COLUMN "clientIds",
--   DROP COLUMN "clientAccess"; ALTER TABLE "User" DROP COLUMN "clientAccess"; DROP TYPE "ClientAccess";

-- CreateEnum
CREATE TYPE "ClientAccess" AS ENUM ('ALL', 'CHOSEN');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "clientAccess" "ClientAccess" NOT NULL DEFAULT 'ALL';

-- AlterTable
ALTER TABLE "Invite" ADD COLUMN     "clientAccess" "ClientAccess" NOT NULL DEFAULT 'ALL',
ADD COLUMN     "clientIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "ClientMember" (
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "addedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientMember_pkey" PRIMARY KEY ("userId","clientId")
);

-- CreateIndex
CREATE INDEX "ClientMember_clientId_idx" ON "ClientMember"("clientId");

-- AddForeignKey
ALTER TABLE "ClientMember" ADD CONSTRAINT "ClientMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientMember" ADD CONSTRAINT "ClientMember_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientMember" ADD CONSTRAINT "ClientMember_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Each existing client project is its creator's own, as a new one is.
INSERT INTO "ClientMember" ("userId", "clientId", "createdAt")
SELECT "createdById", "id", "createdAt" FROM "Client" WHERE "createdById" IS NOT NULL
ON CONFLICT DO NOTHING;
