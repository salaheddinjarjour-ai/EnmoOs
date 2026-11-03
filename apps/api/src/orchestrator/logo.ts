import { AgentEscalation, BudgetExceeded, InvalidAgentInput } from "@enmo/agents";
import { defaultVisualStyle, LOGO_LIMITS, type LogoIdeaDraft } from "@enmo/shared";
import {
  downloadOutput,
  extensionForMimeType,
  isPermanentVisualError,
  type VisualOutput,
  type VisualSubmitResult,
} from "@enmo/providers";
import { UnrecoverableError } from "bullmq";
import type { Deps } from "../deps";
import {
  enqueueLogoRender,
  renderPollDelayMs,
  type LogoMakeJob,
  type LogoRenderJob,
} from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";
import { hasBudgetToday } from "../services/budget";
import { runAgentFor } from "./agent-run";
import { imageSize, RENDER_POLL_MAX_ATTEMPTS } from "./renders";

/*
 * Logo ideas. logo.make asks MANAGER.logo for three concepts; logo.render takes each through the
 * image provider on its own (submit, poll, store). What a person reads on failure is written here
 * in plain words; the provider's own message goes to the log. Every step acts only from the status
 * it expects, so a repeated job does nothing.
 */

const COULD_NOT_WRITE = "Something went wrong while thinking up the ideas. Please try again.";
const BUDGET_SPENT =
  "The team has used up today's AI allowance, so no ideas were made. It resets at midnight UTC.";
const NO_CREDIT =
  "The image service is out of credit, so this logo wasn't drawn. Someone needs to top it up.";
const REFUSED = "The image service refused to draw this one. Try again, or change the wording.";
const COULD_NOT_DRAW = "The image service couldn't draw this one. Please try again.";
const TOOK_TOO_LONG = "The image service took too long with this one. Please try again.";

/** What keeps people out of the picture and the result a mark, whatever the model wrote. */
const LOGO_NEGATIVE_PROMPT =
  "people, person, woman, man, face, hands, hair, body, silhouette, photo, mockup, 3d render, shadows, busy background, tagline";

function plainReason(raw: string): string {
  return /credit|quota|billing|payment/i.test(raw) ? NO_CREDIT : COULD_NOT_DRAW;
}

export function logoRenderPrompt(
  idea: Pick<LogoIdeaDraft, "prompt">,
  businessName: string,
): string {
  return `${idea.prompt.trim()} Concept logo: one flat mark, plain background, no people. "${businessName.trim()}" is lettering only, never a picture of what it says.`;
}

export async function runLogoMake(
  deps: Deps,
  job: LogoMakeJob,
  attempt: RunAttempt,
): Promise<void> {
  const set = await deps.prisma.logoSet.findUnique({
    where: { id: job.setId },
    include: { ideas: { select: { id: true, status: true } } },
  });
  if (!set || set.error) return;
  if (set.ideas.length > 0) {
    // An earlier attempt wrote them but may not have queued them all: the job ids dedupe.
    await queueRenders(
      deps,
      set.ideas.filter((idea) => idea.status === "QUEUED"),
    );
    return;
  }
  const fail = (error: string) =>
    deps.prisma.logoSet.update({ where: { id: set.id }, data: { error } });

  let ideas: LogoIdeaDraft[];
  try {
    const result = await runAgentFor(
      deps,
      "MANAGER.logo",
      { businessName: set.businessName, about: set.about, style: set.style },
      { taskId: null, campaignId: null, clientId: null },
    );
    ideas = result.output.ideas;
  } catch (error) {
    if (error instanceof BudgetExceeded) {
      await fail(BUDGET_SPENT);
      return;
    }
    if (error instanceof AgentEscalation) {
      deps.logger.warn({ err: error, setId: set.id }, "the Manager couldn't write logo ideas");
      await fail(COULD_NOT_WRITE);
      return;
    }
    // Rebuilt from the same row the input would be just as wrong: runtime.ts won't retry it.
    if (error instanceof InvalidAgentInput || attempt.isLast) await fail(COULD_NOT_WRITE);
    throw error;
  }

  await deps.prisma.logoIdea.createMany({
    data: ideas.slice(0, LOGO_LIMITS.ideas).map((idea, position) => ({
      setId: set.id,
      position,
      concept: idea.concept.trim(),
      prompt: logoRenderPrompt(idea, set.businessName),
      provider: deps.visual.name,
      createdAt: deps.clock.now(),
      updatedAt: deps.clock.now(),
    })),
    skipDuplicates: true,
  });
  const rows = await deps.prisma.logoIdea.findMany({
    where: { setId: set.id },
    select: { id: true },
  });
  await queueRenders(deps, rows);
}

async function queueRenders(deps: Deps, ideas: readonly { id: string }[]): Promise<void> {
  for (const idea of ideas) {
    await enqueueLogoRender(deps.queues, { ideaId: idea.id, attempt: 1 });
  }
}

async function failIdea(deps: Deps, ideaId: string, error: string): Promise<void> {
  await deps.prisma.logoIdea.updateMany({
    where: { id: ideaId, status: { in: ["QUEUED", "SUBMITTING", "RENDERING"] } },
    data: { status: "FAILED", error, updatedAt: deps.clock.now() },
  });
}

export async function runLogoRender(
  deps: Deps,
  job: LogoRenderJob,
  attempt: RunAttempt,
): Promise<void> {
  try {
    await step(deps, job);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (isPermanentVisualError(error)) {
      deps.logger.warn({ err: error, ideaId: job.ideaId }, "the provider refused a logo idea");
      await failIdea(deps, job.ideaId, plainReason(reason));
      throw new UnrecoverableError(reason);
    }
    if (attempt.isLast) {
      deps.logger.warn({ err: error, ideaId: job.ideaId }, "a logo idea failed after every retry");
      await failIdea(deps, job.ideaId, plainReason(reason));
    }
    throw error;
  }
}

function again(deps: Deps, job: LogoRenderJob): Promise<string> {
  return enqueueLogoRender(
    deps.queues,
    { ideaId: job.ideaId, attempt: job.attempt + 1 },
    { delayMs: renderPollDelayMs(deps.config, job.attempt) },
  );
}

async function step(deps: Deps, job: LogoRenderJob): Promise<void> {
  const idea = await deps.prisma.logoIdea.findUnique({
    where: { id: job.ideaId },
    include: { set: { select: { businessName: true } } },
  });
  if (!idea) return;

  if (idea.status === "QUEUED") {
    if (await providerIsFull(deps)) {
      if (job.attempt >= RENDER_POLL_MAX_ATTEMPTS) await failIdea(deps, idea.id, TOOK_TOO_LONG);
      else await again(deps, job);
      return;
    }
    // The model's call has its check in the runner. Renders of posts have none, but a logo starts
    // from one press of a button, so it stops when the day's allowance has run out.
    if (!(await hasBudgetToday(deps))) {
      await failIdea(deps, idea.id, BUDGET_SPENT);
      return;
    }
    // A submit is paid for, and its answer can be lost. Claimed first, a retry can't pay again: an
    // idea left here with no job id reads as failed once it goes stale (services/logos.ts).
    const claimed = await deps.prisma.logoIdea.updateMany({
      where: { id: idea.id, status: "QUEUED" },
      data: { status: "SUBMITTING", updatedAt: deps.clock.now() },
    });
    if (claimed.count === 0) return;
    let submitted: VisualSubmitResult;
    try {
      submitted = await deps.visual.submit({
        kind: "IMAGE",
        prompt: idea.prompt,
        negativePrompt: LOGO_NEGATIVE_PROMPT,
        aspectRatio: "1:1",
        durationSec: null,
        seed: null,
        referenceImageUrl: null,
        brand: { name: idea.set.businessName, tokens: defaultVisualStyle() },
        meta: { shotId: `logo${idea.position + 1}`, sceneText: null, version: 1 },
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      deps.logger.warn({ err: error, ideaId: idea.id }, "submitting a logo idea failed");
      await failIdea(deps, idea.id, plainReason(reason));
      return;
    }
    const recorded = await deps.prisma.logoIdea.updateMany({
      where: { id: idea.id, status: "SUBMITTING" },
      data: {
        status: "RENDERING",
        provider: deps.visual.name,
        providerJobId: submitted.jobId,
        providerModel: submitted.model,
        updatedAt: deps.clock.now(),
      },
    });
    if (recorded.count === 0) {
      await deps.visual.cancel?.(submitted.jobId).catch(() => undefined);
      return;
    }
    await again(deps, job);
    return;
  }

  if (idea.status !== "RENDERING" || !idea.providerJobId) return;
  const status = await deps.visual.status(idea.providerJobId);
  switch (status.state) {
    case "queued":
    case "running":
      if (job.attempt >= RENDER_POLL_MAX_ATTEMPTS) await failIdea(deps, idea.id, TOOK_TOO_LONG);
      else await again(deps, job);
      return;
    case "failed":
      deps.logger.warn({ ideaId: idea.id, reason: status.error }, "a logo render failed");
      await failIdea(deps, idea.id, plainReason(status.error ?? ""));
      return;
    case "rejected":
      deps.logger.warn({ ideaId: idea.id, reason: status.error }, "a logo render was refused");
      await failIdea(deps, idea.id, REFUSED);
      return;
    case "succeeded":
      await store(deps, idea, status.outputs ?? []);
      return;
  }
}

/** The provider's limit counts every render it holds, logos and takes alike. */
async function providerIsFull(deps: Deps): Promise<boolean> {
  const limit = deps.visual.maxInFlight;
  if (limit === undefined) return false;
  const [takes, logos] = await Promise.all([
    deps.prisma.asset.count({
      where: { status: "RENDERING", provider: deps.visual.name, providerJobId: { not: null } },
    }),
    deps.prisma.logoIdea.count({
      where: { status: { in: ["SUBMITTING", "RENDERING"] }, provider: deps.visual.name },
    }),
  ]);
  return takes + logos >= limit;
}

async function store(
  deps: Deps,
  idea: { id: string; setId: string },
  outputs: readonly VisualOutput[],
): Promise<void> {
  const [main] = outputs;
  if (!main) {
    await failIdea(deps, idea.id, COULD_NOT_DRAW);
    return;
  }
  const file = await downloadOutput(main, deps.fetch);
  // Decodes every pixel: a truncated download fails here and the job's retry fetches it again.
  await imageSize(file.bytes);
  const key = `logos/${idea.setId}/${idea.id}.${extensionForMimeType(file.mimeType)}`;
  const { url } = await deps.storage.put(key, file.bytes, file.mimeType);
  const stored = await deps.prisma.logoIdea.updateMany({
    where: { id: idea.id, status: "RENDERING" },
    data: {
      status: "READY",
      storageKey: key,
      url,
      mimeType: file.mimeType,
      updatedAt: deps.clock.now(),
    },
  });
  // Marked failed while this was downloading: the person was told so, and it stays that way.
  if (stored.count === 0) await deps.storage.delete(key);
}
