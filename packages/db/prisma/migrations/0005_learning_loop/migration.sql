-- AlterTable: the Strategist's pillars per campaign, and its hook plan per post.
ALTER TABLE "Campaign" ADD COLUMN     "pillars" JSONB;

ALTER TABLE "Post" ADD COLUMN     "hookType" TEXT,
ADD COLUMN     "targetHookSec" DOUBLE PRECISION;

-- AlterTable: a learning's direction and threshold, which the Strategist acts on. No learning was
-- written before this phase; the temporary default only lets the column be added to a table with
-- rows in it.
ALTER TABLE "LearningLog" ADD COLUMN     "direction" TEXT NOT NULL DEFAULT 'higher',
ADD COLUMN     "threshold" DOUBLE PRECISION;
ALTER TABLE "LearningLog" ALTER COLUMN "direction" DROP DEFAULT;

-- One capture per variant and checkpoint: keep the earliest of any duplicates before enforcing it.
DELETE FROM "PerformanceMetric" AS metric
USING "PerformanceMetric" AS earlier
WHERE metric."variantId" = earlier."variantId"
  AND metric."ageHours" = earlier."ageHours"
  AND (metric."capturedAt", metric."id") > (earlier."capturedAt", earlier."id");

-- CreateIndex
CREATE UNIQUE INDEX "PerformanceMetric_variantId_ageHours_key" ON "PerformanceMetric"("variantId", "ageHours");
