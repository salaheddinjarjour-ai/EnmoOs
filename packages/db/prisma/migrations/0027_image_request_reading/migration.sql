-- A picture asked for in a conversation keeps what the Manager understood (shown with the picture)
-- and the client's own photos it is made from (Upload ids).
-- Additive: one nullable column and one with a default.
-- Rollback: ALTER TABLE "ImageRequest" DROP COLUMN "understood", DROP COLUMN "referenceIds";

-- AlterTable
ALTER TABLE "ImageRequest" ADD COLUMN     "referenceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "understood" TEXT;
