import { AgentEscalation, BudgetExceeded } from "@enmo/agents";
import type { Prisma } from "@enmo/db";
import type { BrandKitExtraction, BrandKitFindings, ManagerProfileOutput } from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import type { Deps } from "../../deps";
import { decodeText, SITE_FETCH_LIMITS, SiteFetchError } from "../../lib/safe-fetch";
import { runAgentFor } from "../../orchestrator/agent-run";
import { brandContextOf } from "../../orchestrator/context";
import { entityUpdated } from "../../realtime/entity";
import { buildExtraction, readPage } from "../../services/brand-kit-model";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * brandkit.extract (agents queue): reads a client's website and writes a proposal for its brand kit.
 * Code does the reading (the guarded fetcher, then brand-kit-model's scan of the page and up to
 * three style sheets); MANAGER.profile turns the findings and the discovery answers into a voice
 * summary, a palette, fonts and a first skill file. The proposal ends READY for a person to
 * review; nothing here changes the client. A site that is down or slow is retried by BullMQ;
 * anything else ends as a FAILED proposal with a reason the team can read.
 */
export const brandKitExtractProcessor: JobProcessor = async (job, deps) => {
  const { proposalId } = parseJobData(JOB.brandKitExtract, job.data);
  const proposal = await deps.prisma.brandKitProposal.findUnique({
    where: { id: proposalId },
    include: { client: true },
  });
  if (!proposal || (proposal.status !== "QUEUED" && proposal.status !== "RUNNING")) {
    return { skipped: "not waiting" };
  }
  const subject = { id: proposal.id, clientId: proposal.clientId };
  if (proposal.client.archivedAt) {
    await setProposal(deps, proposal.id, {
      status: "FAILED",
      error: "This client was archived, so its website was not read.",
    });
    await entityUpdated(deps, "clientProfile", subject);
    return { skipped: "client archived" };
  }

  await setProposal(deps, proposal.id, { status: "RUNNING", error: null });
  await entityUpdated(deps, "clientProfile", subject);

  try {
    const site = await readSite(deps, proposal.url);
    const { output } = await runAgentFor(
      deps,
      "MANAGER.profile",
      { brand: brandContextOf(proposal.client), site },
      { taskId: null, campaignId: null, clientId: proposal.clientId },
      { readerId: proposal.createdById },
    );
    const run = await deps.prisma.agentRun.findFirst({
      where: { clientId: proposal.clientId, agent: "MANAGER", action: "profile" },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    const suggestion = normalised(output);
    const findings: BrandKitFindings = { ...site, suggestion };
    await setProposal(deps, proposal.id, {
      status: "READY",
      findings,
      voiceSummary: suggestion.voiceSummary,
      error: null,
      agentRunId: run?.id ?? null,
    });
    await entityUpdated(deps, "clientProfile", subject);
    return { colors: site.colors.length, fonts: site.fonts.length, logos: site.logos.length };
  } catch (error) {
    const failure = describeFailure(error);
    if (failure.retryable && !runAttempt(job).isLast) {
      // BullMQ tries again: show it as waiting, not stuck on RUNNING.
      await setProposal(deps, proposal.id, { status: "QUEUED" });
      await entityUpdated(deps, "clientProfile", subject);
      throw error;
    }
    deps.logger.error({ err: error, proposalId }, "brand kit scan failed");
    await setProposal(deps, proposal.id, { status: "FAILED", error: failure.message });
    await entityUpdated(deps, "clientProfile", subject);
    throw new UnrecoverableError(failure.message);
  }
};

function setProposal(
  deps: Deps,
  id: string,
  data: Prisma.BrandKitProposalUncheckedUpdateInput,
): Promise<unknown> {
  return deps.prisma.brandKitProposal.update({ where: { id }, data, select: { id: true } });
}

/** The page, then the style sheets it names (a sheet that can't be read is skipped, not fatal). */
async function readSite(deps: Deps, url: string): Promise<BrandKitExtraction> {
  const page = await deps.siteFetcher.fetch(url, {
    allow: ["html"],
    maxBytes: SITE_FETCH_LIMITS.htmlMaxBytes,
  });
  const read = readPage(decodeText(page), page.url);
  const sheets: string[] = [];
  for (const href of read.stylesheetUrls) {
    try {
      const sheet = await deps.siteFetcher.fetch(href, {
        allow: ["css"],
        maxBytes: SITE_FETCH_LIMITS.cssMaxBytes,
      });
      sheets.push(decodeText(sheet));
    } catch (error) {
      deps.logger.debug({ err: error, href }, "style sheet skipped");
    }
  }
  return buildExtraction(read, sheets);
}

/** Palette colours are stored as #RRGGBB in capitals, however the model wrote them. */
function normalised(output: ManagerProfileOutput): ManagerProfileOutput {
  const { palette } = output;
  const upper = (hex: string | null) => (hex === null ? null : hex.toUpperCase());
  return {
    ...output,
    palette: {
      primary: upper(palette.primary),
      secondary: upper(palette.secondary),
      accent: upper(palette.accent),
      background: upper(palette.background),
      text: upper(palette.text),
    },
  };
}

function describeFailure(error: unknown): { message: string; retryable: boolean } {
  if (error instanceof SiteFetchError) {
    return {
      message: error.message,
      retryable: error.code === "timeout" || error.code === "network",
    };
  }
  if (error instanceof BudgetExceeded) {
    return { message: "The daily AI budget is used up. Try again tomorrow.", retryable: false };
  }
  if (error instanceof AgentEscalation) {
    return {
      message:
        "The assistant could not write a usable profile from this site. Try again, or write the skill file by hand.",
      retryable: false,
    };
  }
  return { message: "The scan could not be finished. Try again in a moment.", retryable: true };
}
