-- The app in Arabic: User.language is the language a person chose for it ("en" or "ar").
-- Additive: one nullable column.
-- Rollback: ALTER TABLE "User" DROP COLUMN "language";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "language" TEXT;
