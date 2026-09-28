-- AlterTable: what an agent attempt thought (the model's summarized thinking, or MockLlm's
-- narrative), and the live stream it was shown on, so the activity drawer can swap a finished
-- stream for the stored attempt.
ALTER TABLE "AgentRun" ADD COLUMN "thinkingText" TEXT,
ADD COLUMN "streamId" TEXT;
