-- Client setup (docs/plans/2026-11-05-gitnexus-plan-enmo-full-experience-integration.md,
-- milestone 2). Additive only: three columns and one foreign key.
--   Client.createdById  who created the client; null for clients made before this migration
--   Client.inSetup      true while its creator is still adding material and reviewing the profile.
--                       False by default, so every existing client stays a working project.
--   User.welcomedAt     when the person went through the first sign-in prompt. Every existing
--                       account is marked as having been through it, so nobody who already uses
--                       the product is sent to it.
-- Rollback:
--   ALTER TABLE "Client" DROP CONSTRAINT "Client_createdById_fkey";
--   ALTER TABLE "Client" DROP COLUMN "createdById", DROP COLUMN "inSetup";
--   ALTER TABLE "User" DROP COLUMN "welcomedAt";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "welcomedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "inSetup" BOOLEAN NOT NULL DEFAULT false;

-- Existing accounts have been in already.
UPDATE "User" SET "welcomedAt" = CURRENT_TIMESTAMP;

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
