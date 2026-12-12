-- Deleting one's own account from the app: User.deletedAt is when the person did it. The row stays,
-- its personal data erased, so their work keeps an author ("Deleted user").
-- Additive: one nullable column.
-- Rollback: ALTER TABLE "User" DROP COLUMN "deletedAt";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "deletedAt" TIMESTAMP(3);
