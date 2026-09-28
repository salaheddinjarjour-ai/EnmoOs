-- AlterTable: the category a categorical learning is about (the hook type, pillar or post type its
-- evidence posts share), so the Strategist can act on a hook-type or pillar learning.
ALTER TABLE "LearningLog" ADD COLUMN "category" TEXT;

-- Learnings written before this column name their category through their evidence posts: the one
-- value those posts share. One the posts no longer agree on stays null and is never offered.
UPDATE "LearningLog" AS learning
SET "category" = shared.value
FROM (
  SELECT l.id, MIN(v.value) AS value
  FROM "LearningLog" AS l
  JOIN "Post" AS p ON p.id = ANY (l."evidencePostIds")
  CROSS JOIN LATERAL (
    SELECT CASE l.metric
      WHEN 'hook_type' THEN p."hookType"
      WHEN 'pillar' THEN p.pillar
      WHEN 'post_type' THEN p.type::text
    END AS value
  ) AS v
  WHERE l.metric IN ('hook_type', 'pillar', 'post_type')
  GROUP BY l.id
  HAVING COUNT(v.value) = COUNT(*) AND COUNT(DISTINCT v.value) = 1
) AS shared
WHERE learning.id = shared.id;

-- AlterTable: the earliest second a video's hook may land, when a learning the Strategist acted on
-- favours later hooks; the Copywriter is held to it along with targetHookSec.
ALTER TABLE "Post" ADD COLUMN "minHookSec" DOUBLE PRECISION;

-- AlterTable: when a publish job was put on its slot, by the API clock: a campaign is ready once
-- its last variant is slotted (Brief→Ready), which may be days after its last approval when a
-- teammate places a variant the Publisher found no slot for.
ALTER TABLE "PublishJob" ADD COLUMN "slottedAt" TIMESTAMP(3);
