import { readFile, stat } from "node:fs/promises";
import { AgentEscalation, BudgetExceeded, type LlmImageBlock } from "@enmo/agents";
import type { Client, Prisma } from "@enmo/db";
import { StorageCopyError, toReviewImage, withLocalCopy } from "@enmo/providers";
import {
  ONBOARDING_LIMITS,
  type BrandKitExtraction,
  type ManagerOnboardInput,
  type OnboardingDocument,
  type OnboardingFieldKey,
  type OnboardingPage,
  type OnboardingQuestionDto,
  type OnboardingSourceEntry,
  type OnboardingSourceStatus,
} from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import type { Deps } from "../../deps";
import { decodeText, SITE_FETCH_LIMITS, SiteFetchError } from "../../lib/safe-fetch";
import { runAgentFor } from "../../orchestrator/agent-run";
import { brandContextOf } from "../../orchestrator/context";
import { EventBatch } from "../../orchestrator/events";
import { createAgentMessage, messageCreated } from "../../orchestrator/messages";
import { entityUpdated } from "../../realtime/entity";
import { buildExtraction, readPage } from "../../services/brand-kit-model";
import { currentSkillContent } from "../../services/client-skill";
import { lastAcceptedOf, profileNowOf } from "../../services/onboarding";
import {
  buildFields,
  lockedFields,
  questionsMessage,
  questionsOf,
  sourceKeyOf,
  type LogoCandidate,
  type SourceLabeler,
} from "../../services/onboarding-model";
import {
  documentKindOf,
  READ_LIMITS,
  readDocument,
  UnreadableError,
} from "../../services/onboarding-readers";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * onboarding.run (agents queue, roadmap item 2): reads a client's website and every READY file on
 * its shelf (documents as text, pictures as images, recordings through their transcripts), has
 * MANAGER.onboard propose the profile with a source per field, and leaves the proposal READY for
 * a person. Everything it tried to read is listed with how it went; nothing is skipped in
 * silence. A run whose material equals the last proposal's is dropped as nothing new (unless a
 * person asked for it). Nothing here changes the client.
 */
export const onboardingRunProcessor: JobProcessor = async (job, deps) => {
  const { proposalId } = parseJobData(JOB.onboardingRun, job.data);
  const proposal = await deps.prisma.onboardingProposal.findUnique({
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
      error: "This client was archived, so its material was not read.",
    });
    await entityUpdated(deps, "clientProfile", subject);
    return { skipped: "client archived" };
  }

  await setProposal(deps, proposal.id, { status: "RUNNING", error: null });
  await entityUpdated(deps, "clientProfile", subject);

  let material: Material | null = null;
  try {
    material = await gatherMaterial(deps, proposal.client);
    if (proposal.trigger !== "manual") {
      const previous = await deps.prisma.onboardingProposal.findFirst({
        where: {
          clientId: proposal.clientId,
          id: { not: proposal.id },
          status: { in: ["READY", "ACCEPTED"] },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { sourceKey: true },
      });
      if (previous && previous.sourceKey === material.sourceKey) {
        await deps.prisma.onboardingProposal.delete({ where: { id: proposal.id } });
        await entityUpdated(deps, "clientProfile", subject);
        return { skipped: "nothing new" };
      }
    }

    const skillFile = await currentSkillContent(deps.prisma, proposal.clientId);
    const now = profileNowOf(proposal.client, skillFile);
    const locks = lockedFields(now, await lastAcceptedOf(deps.prisma, proposal.clientId));
    const locked = [...locks.keys()].filter(
      (key): key is OnboardingFieldKey => key !== "skillFile" && key !== "logo",
    );
    const input: ManagerOnboardInput = {
      brand: brandContextOf(proposal.client),
      website: material.website,
      documents: material.documents,
      locked,
    };
    const { output } = await runAgentFor(
      deps,
      "MANAGER.onboard",
      input,
      { taskId: null, campaignId: null, clientId: proposal.clientId },
      {
        readerId: proposal.createdById,
        ...(material.images.length > 0 ? { images: material.images } : {}),
      },
    );
    const run = await deps.prisma.agentRun.findFirst({
      where: { clientId: proposal.clientId, agent: "MANAGER", action: "onboard" },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    const questions = questionsOf(output);
    const fields = buildFields({
      output,
      client: now,
      locks,
      logo: material.logo,
      labelOf: material.labelOf,
      questions,
    });
    await setProposal(deps, proposal.id, {
      status: "READY",
      sources: toJson(material.sources),
      sourceKey: material.sourceKey,
      fields: toJson(fields),
      skillFile: fields.skillFile.proposed || null,
      questions: toJson(questions),
      error: null,
      agentRunId: run?.id ?? null,
    });
    await postQuestions(deps, proposal.client, material, questions);
    await entityUpdated(deps, "clientProfile", subject);
    return {
      files: material.files,
      documents: material.documents.length,
      questions: questions.length,
    };
  } catch (error) {
    const failure = describeFailure(error);
    const sources = material ? { sources: toJson(material.sources) } : {};
    if (failure.retryable && !runAttempt(job).isLast) {
      // BullMQ tries again: show it as waiting, not stuck on RUNNING.
      await setProposal(deps, proposal.id, { status: "QUEUED", ...sources });
      await entityUpdated(deps, "clientProfile", subject);
      throw error;
    }
    deps.logger.error({ err: error, proposalId }, "onboarding run failed");
    await setProposal(deps, proposal.id, { status: "FAILED", error: failure.message, ...sources });
    await entityUpdated(deps, "clientProfile", subject);
    throw new UnrecoverableError(failure.message);
  }
};

const toJson = (value: unknown) => value as Prisma.InputJsonValue;

function setProposal(
  deps: Deps,
  id: string,
  data: Prisma.OnboardingProposalUncheckedUpdateInput,
): Promise<unknown> {
  return deps.prisma.onboardingProposal.update({ where: { id }, data, select: { id: true } });
}

/* ─── The material ──────────────────────────────────────────────────────────────────────────── */

interface Material {
  website: BrandKitExtraction | null;
  documents: OnboardingDocument[];
  /** The pictures, in the order their documents are listed. */
  images: LlmImageBlock[];
  sources: OnboardingSourceEntry[];
  sourceKey: string;
  logo: LogoCandidate | null;
  labelOf: SourceLabeler;
  /** READY uploads on the shelf, read or not. */
  files: number;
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

/** The stored file's bytes, through a local copy, never a URL. */
function readStored(deps: Deps, key: string): Promise<Buffer> {
  return withLocalCopy(
    deps.storage,
    key,
    async (file) => {
      const info = await stat(file);
      if (info.size > READ_LIMITS.fileBytes) {
        throw new UnreadableError(
          `The file is larger than ${Math.round(READ_LIMITS.fileBytes / 1024 / 1024)} MB, so it was not read.`,
        );
      }
      return readFile(file);
    },
    { maxBytes: READ_LIMITS.fileBytes },
  );
}

function reasonOf(error: unknown): string {
  if (error instanceof UnreadableError || error instanceof StorageCopyError) return error.message;
  return "The file could not be read.";
}

/** Pages cut to the per-document and overall character budgets. */
function capPages(
  pages: readonly OnboardingPage[],
  usedSoFar: number,
): { pages: OnboardingPage[]; truncated: boolean; chars: number } {
  const budget = Math.max(
    0,
    Math.min(ONBOARDING_LIMITS.documentChars, ONBOARDING_LIMITS.totalChars - usedSoFar),
  );
  const out: OnboardingPage[] = [];
  let used = 0;
  let truncated = false;
  for (const page of pages) {
    if (used >= budget) {
      truncated = true;
      break;
    }
    const room = budget - used;
    const text = page.text.length > room ? page.text.slice(0, room) : page.text;
    if (text.length < page.text.length) truncated = true;
    out.push({ ...page, text });
    used += text.length;
  }
  return { pages: out, truncated, chars: used };
}

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

function pageWord(kind: OnboardingDocument["kind"], count: number): string {
  const one = kind === "pptx" ? "slide" : kind === "xlsx" || kind === "csv" ? "sheet" : "page";
  return count === 1 ? one : `${one}s`;
}

async function gatherMaterial(deps: Deps, client: Client): Promise<Material> {
  const sources: OnboardingSourceEntry[] = [];
  const documents: OnboardingDocument[] = [];
  const images: LlmImageBlock[] = [];
  let logo: LogoCandidate | null = null;
  let website: BrandKitExtraction | null = null;

  if (client.website) {
    try {
      website = await readSite(deps, client.website);
      sources.push({
        kind: "website",
        id: client.website,
        label: client.website,
        status: "read",
        detail: `${website.headings.length} headings, ${website.paragraphs.length} paragraphs, ${website.colors.length} colours`,
        pages: 1,
      });
    } catch (error) {
      deps.logger.warn({ err: error, clientId: client.id }, "onboarding: website not read");
      sources.push({
        kind: "website",
        id: client.website,
        label: client.website,
        status: "unreadable",
        detail: error instanceof SiteFetchError ? error.message : "The site could not be read.",
        pages: 0,
      });
    }
  }

  const uploads = await deps.prisma.upload.findMany({
    where: { clientId: client.id, status: "READY", archivedAt: null, storageKey: { not: null } },
    include: { transcript: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const keyParts: string[] = [];
  let totalChars = 0;
  const full = () => documents.length >= ONBOARDING_LIMITS.documents;
  for (const upload of uploads) {
    const entry = (status: OnboardingSourceStatus, detail: string, pages = 0) =>
      sources.push({
        kind: "upload",
        id: upload.id,
        label: upload.fileName,
        status,
        detail,
        pages,
      });
    keyParts.push(upload.id);
    const kind = documentKindOf(upload.mimeType, upload.fileName);
    if (kind === null) {
      entry("unreadable", `${upload.mimeType} files are not read.`);
      continue;
    }
    if (kind === "video" || kind === "audio") {
      const transcript = upload.transcript;
      if (!transcript) {
        entry(
          "unreadable",
          "Not transcribed: only footage and voice notes are written out as text.",
        );
        continue;
      }
      if (transcript.status === "QUEUED" || transcript.status === "RUNNING") {
        keyParts[keyParts.length - 1] = `${upload.id}~waiting`;
        entry("waiting", "The transcript is still being written; it is read when it lands.");
        continue;
      }
      if (transcript.status === "FAILED") {
        entry("unreadable", transcript.error ?? "The transcript failed.");
        continue;
      }
      // Without a transcription service (TRANSCRIPTION_PROVIDER=mock) the stand-in writes
      // sample sentences without opening the file: none of them may reach the profile. The key
      // changes once a real service writes the transcript, so the next run reads it then.
      if (transcript.provider === "mock") {
        keyParts[keyParts.length - 1] = `${upload.id}~sample`;
        entry(
          "unreadable",
          "Sample text made without a transcription service, not what was said, so it isn't read.",
        );
        continue;
      }
      const text = transcript.text.trim();
      if (!text) {
        entry("empty", "The transcript is empty.");
        continue;
      }
      if (full()) {
        entry(
          "skipped",
          `Only the newest ${ONBOARDING_LIMITS.documents} files are read in one run.`,
        );
        continue;
      }
      const capped = capPages([{ page: 1, label: "transcript", text }], totalChars);
      totalChars += capped.chars;
      documents.push({
        id: upload.id,
        fileName: upload.fileName,
        kind,
        note: upload.note,
        pages: capped.pages,
        truncated: capped.truncated,
      });
      entry("read", `transcript, ${words(text)} words${capped.truncated ? " (cut)" : ""}`, 1);
      continue;
    }
    if (full()) {
      entry("skipped", `Only the newest ${ONBOARDING_LIMITS.documents} files are read in one run.`);
      continue;
    }
    if (kind === "image") {
      if (images.length >= ONBOARDING_LIMITS.images) {
        entry(
          "skipped",
          `Only the newest ${ONBOARDING_LIMITS.images} pictures are shown to the model.`,
        );
        continue;
      }
      try {
        const bytes = await readStored(deps, upload.storageKey!);
        const image = await toReviewImage(bytes);
        images.push({ type: "image", mediaType: image.mediaType, data: image.data });
        documents.push({
          id: upload.id,
          fileName: upload.fileName,
          kind: "image",
          note: upload.note,
          pages: [],
          truncated: false,
        });
        if (!logo && /logo/i.test(upload.fileName)) {
          logo = { uploadId: upload.id, fileName: upload.fileName };
        }
        entry("read", `picture, ${image.width}×${image.height}`, 0);
      } catch (error) {
        entry("unreadable", reasonOf(error));
      }
      continue;
    }
    try {
      const bytes = await readStored(deps, upload.storageKey!);
      const read = readDocument(kind, bytes);
      if (read.pages.length === 0) {
        entry("empty", "No text was found in the file.");
        continue;
      }
      const capped = capPages(read.pages, totalChars);
      if (capped.pages.length === 0) {
        entry("skipped", "The reading limit for one run was reached before this file.");
        continue;
      }
      totalChars += capped.chars;
      documents.push({
        id: upload.id,
        fileName: upload.fileName,
        kind,
        note: upload.note,
        pages: capped.pages,
        truncated: capped.truncated,
      });
      entry(
        "read",
        `${capped.pages.length} ${pageWord(kind, capped.pages.length)}, ${capped.chars.toLocaleString("en-US")} characters${capped.truncated ? " (cut)" : ""}`,
        capped.pages.length,
      );
    } catch (error) {
      entry("unreadable", reasonOf(error));
    }
  }

  const labels = new Map(
    documents.map((document) => [
      document.id,
      {
        fileName: document.fileName,
        pages: new Map(document.pages.map((page) => [page.page, page.label])),
      },
    ]),
  );
  const labelOf: SourceLabeler = (source) => {
    switch (source.kind) {
      case "file": {
        const document = labels.get(source.ref);
        if (!document) return source.ref;
        const page = document.pages.get(source.page);
        return page ? `${document.fileName}, ${page}` : document.fileName;
      }
      case "website":
        return source.ref;
      case "discovery":
        return `discovery: ${source.ref}`;
      case "answer":
        return "your answer";
      case "none":
        return null;
    }
  };
  return {
    website,
    documents,
    images,
    sources,
    sourceKey: sourceKeyOf(client.website, keyParts),
    logo,
    labelOf,
    files: uploads.length,
  };
}

/* ─── The client's thread ───────────────────────────────────────────────────────────────────── */

/** One Manager message with the questions, in the client's newest campaign thread, when it has one. */
async function postQuestions(
  deps: Deps,
  client: Client,
  material: Material,
  questions: readonly OnboardingQuestionDto[],
): Promise<void> {
  if (questions.length === 0) return;
  try {
    const campaign = await deps.prisma.campaign.findFirst({
      where: { clientId: client.id, thread: { isNot: null } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { thread: { select: { id: true } } },
    });
    const threadId = campaign?.thread?.id;
    if (!threadId) return;
    const message = await createAgentMessage(deps.prisma, {
      threadId,
      kind: "TEXT",
      agent: "MANAGER",
      content: questionsMessage(
        client.name,
        { files: material.documents.length, website: material.website !== null },
        questions,
      ),
      payload: null,
    });
    await messageCreated(new EventBatch(), message).publish(deps);
  } catch (error) {
    deps.logger.warn(
      { err: error, clientId: client.id },
      "could not post the onboarding questions",
    );
  }
}

/* ─── Failures ──────────────────────────────────────────────────────────────────────────────── */

function describeFailure(error: unknown): { message: string; retryable: boolean } {
  if (error instanceof BudgetExceeded) {
    return { message: "The daily AI budget is used up. Try again tomorrow.", retryable: false };
  }
  if (error instanceof AgentEscalation) {
    return {
      message:
        "The assistant could not write a usable profile from this material. Try again, or fill the profile by hand.",
      retryable: false,
    };
  }
  if (error instanceof StorageCopyError) {
    return { message: error.message, retryable: error.retryable };
  }
  return { message: "The material could not be read. Try again in a moment.", retryable: true };
}
