-- Each stage of a project has its own statuses ("offer.sent", "build.developing"); the key of the
-- one chosen. Null for projects from before: they show their stage's first of their status's kind.
ALTER TABLE "Project" ADD COLUMN "stageStatus" TEXT;
