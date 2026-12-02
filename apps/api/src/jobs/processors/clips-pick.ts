import { AgentEscalation, BudgetExceeded } from "@enmo/agents";
import {
  CLIP_LIMITS,
  CLIP_SENTENCES_MAX,
  resolveClipPicks,
  transcriptSentences,
  type ClipsPickInput,
} from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import { runAgentFor } from "../../orchestrator/agent-run";
import { entityUpdated } from "../../realtime/entity";
import { footageDurationMs, readySegments } from "../../services/clips";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * clips.pick (agents queue, Phase 2 unit G): reads the transcript of a footage upload as numbered
 * sentences, asks VISUAL_DIRECTOR.clips which stretches work as shorts, and stores what survives
 * the rules in code (resolveClipPicks: inside the footage, 15 to 60 seconds, on sentence
 * boundaries, no overlap with each other or with clips the team already kept or dropped) as
 * PROPOSED ClipCandidates. A second search replaces the proposals still waiting for a decision and
 * leaves every clip the team acted on alone. A failure the retries can't fix ends with a reason
 * the team can read.
 */
export const clipsPickProcessor: JobProcessor = async (job, deps) => {
  const { uploadId } = parseJobData(JOB.clipsPick, job.data);
  const upload = await deps.prisma.upload.findUnique({
    where: { id: uploadId },
    select: {
      id: true,
      clientId: true,
      campaignId: true,
      createdById: true,
      kind: true,
      status: true,
      fileName: true,
      note: true,
      durationSec: true,
      client: { select: { name: true, bannedWords: true } },
      transcript: { select: { status: true, segments: true, language: true, provider: true } },
    },
  });
  if (!upload || upload.kind !== "FOOTAGE" || upload.status !== "READY") {
    return { skipped: "not footage that is stored" };
  }
  const segments = readySegments(upload);
  if (!segments) return { skipped: "no transcript yet" };
  const subject = { id: upload.id, clientId: upload.clientId, campaignId: upload.campaignId };

  const sentences = transcriptSentences(segments).slice(0, CLIP_SENTENCES_MAX);
  const durationMs = footageDurationMs(upload, segments);
  if (sentences.length === 0 || durationMs === null || durationMs < CLIP_LIMITS.minMs) {
    return { created: 0, reason: "shorter than a clip" };
  }

  // What the team already acted on stays, and new proposals keep clear of it (dropped ones too:
  // nobody wants the stretch they threw away proposed again).
  const acted = await deps.prisma.clipCandidate.findMany({
    where: { uploadId, status: { not: "PROPOSED" } },
    select: { startMs: true, endMs: true, rank: true, status: true },
  });
  const kept = acted.filter((clip) => clip.status !== "DISMISSED").length;
  const room = CLIP_LIMITS.maxClips - kept;
  if (room <= 0) return { created: 0, reason: "already as many clips as the limit" };

  const limits = { minMs: CLIP_LIMITS.minMs, maxMs: CLIP_LIMITS.maxMs, maxClips: room };
  const input: ClipsPickInput = {
    client: { name: upload.client.name, bannedWords: upload.client.bannedWords },
    upload: {
      fileName: upload.fileName,
      durationMs,
      language: upload.transcript?.language ?? null,
      note: upload.note,
    },
    limits,
    sentences: sentences.map(({ index, startMs, endMs, text }) => ({
      index,
      startMs,
      endMs,
      text,
    })),
  };

  let output;
  try {
    ({ output } = await runAgentFor(
      deps,
      "VISUAL_DIRECTOR.clips",
      input,
      { taskId: null, campaignId: upload.campaignId, clientId: upload.clientId },
      { readerId: upload.createdById },
    ));
  } catch (error) {
    if (!runAttempt(job).isLast && !(error instanceof AgentEscalation)) throw error;
    deps.logger.error({ err: error, uploadId }, "picking clips failed");
    throw new UnrecoverableError(failureMessage(error));
  }

  const clips = resolveClipPicks(output.clips, sentences, limits, durationMs, acted);
  const run = await deps.prisma.agentRun.findFirst({
    where: { clientId: upload.clientId, agent: "VISUAL_DIRECTOR", action: "clips", outcome: "OK" },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  const firstRank = Math.max(0, ...acted.map((clip) => clip.rank)) + 1;
  await deps.prisma.$transaction([
    deps.prisma.clipCandidate.deleteMany({ where: { uploadId, status: "PROPOSED" } }),
    deps.prisma.clipCandidate.createMany({
      data: clips.map((clip) => ({
        uploadId,
        clientId: upload.clientId,
        rank: firstRank + clip.rank - 1,
        startMs: clip.startMs,
        endMs: clip.endMs,
        title: clip.title,
        hook: clip.hook,
        reason: clip.reason,
        score: clip.score,
        // Kept with the clip, so one picked from the mock's sample text still says so after the
        // recording is transcribed again.
        transcriptProvider: upload.transcript?.provider ?? null,
        agentRunId: run?.id ?? null,
      })),
    }),
  ]);
  await entityUpdated(deps, "clip", subject);
  return { created: clips.length, proposed: output.clips.length };
};

/** What the team reads when the picker could not be run to a usable answer. */
function failureMessage(error: unknown): string {
  if (error instanceof BudgetExceeded) return "Today's AI budget is used up. Try again tomorrow.";
  if (error instanceof AgentEscalation) {
    return "The picker couldn't find stretches that fit the rules. Try again, or trim the footage.";
  }
  return "Clips couldn't be picked right now. Try again in a moment.";
}
