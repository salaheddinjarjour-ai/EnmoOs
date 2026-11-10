-- AlterTable: who wrote the transcript a clip was found in, so a clip picked from the mock's
-- sample text keeps its warning after the recording is transcribed again by a real service.
-- Additive: existing clips take their recording's current transcript provider, which is the one
-- they were picked from unless it was transcribed again since (on live, every transcript so far is
-- the mock's).
-- Rollback: ALTER TABLE "ClipCandidate" DROP COLUMN "transcriptProvider";
ALTER TABLE "ClipCandidate" ADD COLUMN "transcriptProvider" TEXT;

UPDATE "ClipCandidate" AS c
SET "transcriptProvider" = t."provider"
FROM "Transcript" AS t
WHERE t."uploadId" = c."uploadId";
