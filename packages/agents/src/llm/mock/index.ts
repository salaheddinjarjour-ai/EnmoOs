import type { z } from "zod";
import {
  AdapterInput,
  AnalystInput,
  ClipsPickInput,
  CopywriterInput,
  DEFAULT_LLM_MODEL,
  DesignInput,
  DesignReviewInput,
  ManagerIntakeInput,
  ManagerOnboardInput,
  ManagerPlanInput,
  ManagerProfileInput,
  ManagerQaInput,
  MediaPlanInput,
  PublisherInput,
  ReportInput,
  StrategistInput,
  LogoInput,
  SteerInput,
  AnswerInput,
  ImproveInput,
  ReadInput,
  TeachInput,
  VisualDirectInput,
  VisualReviewInput,
  type Brief,
  type PostContext,
} from "@enmo/shared";
import type {
  LlmClient,
  LlmDelta,
  LlmRefusal,
  LlmRequest,
  LlmResponse,
  LlmStopReason,
} from "../types";
import { adapterSubject, mockAdapt, mockAdaptWithBannedWord } from "./adapter";
import { analystSubject, mockAnalysis } from "./analyst";
import { mockCallOf, type MockCall } from "./call";
import { clipsSubject, mockClipsPick, narrateClips } from "./clips";
import { mockCopy, mockCopyWithBannedWord } from "./copywriter";
import {
  designReviewSubject,
  designSubject,
  mockDesign,
  mockDesignReview,
  mockDesignWithBannedWord,
  mockWeakDesignReview,
} from "./designer";
import { faultAt, parseMockFaults, type MockFault, type MockFaultKind } from "./faults";
import { mockIntake } from "./intake";
import { mockOnboard, onboardSubject } from "./onboarding";
import { mockPlan } from "./plan";
import { mockProfile, profileSubject } from "./profile";
import { mockPublisherSchedule, publisherSubject } from "./publisher";
import { mockQa, mockWeakQa } from "./qa";
import { mediaPlanSubject, mockMediaPlan, narrateMediaPlan } from "./media-buyer";
import { mockReport, narrateReport } from "./report";
import { hashOf } from "./seed";
import { mockStrategy, strategistSubject } from "./strategist";
import { mockTeach, narrateTeach, teachSubject } from "./teach";
import { mockSteer, narrateSteer, steerSubject } from "./steer";
import { answerSubject, mockAnswer, narrateAnswer } from "./answer";
import {
  improveSubject,
  mockImprove,
  mockRead,
  narrateImprove,
  narrateRead,
  readSubject,
} from "./read";
import { logoSubject, mockLogo, narrateLogo } from "./logo";
import {
  narrateAdapt,
  narrateAnalysis,
  narrateCopy,
  narrateDesign,
  narrateDesignReview,
  narrateDirect,
  narrateIntake,
  narrateOnboard,
  narratePlan,
  narrateProfile,
  narrateQa,
  narrateReview,
  narrateSchedule,
  narrateStrategy,
} from "./thinking";
import {
  mockVisualDirect,
  mockVisualDirectWithBannedWord,
  mockVisualReview,
  mockWeakVisualReview,
  visualDirectSubject,
  visualReviewSubject,
} from "./visual-director";

export {
  MOCK_FAULT_KINDS,
  faultAt,
  parseMockFaults,
  type MockFault,
  type MockFaultKind,
} from "./faults";
export { REVISION_PREFIX } from "./copywriter";
export { MOCK_HOOK_SPREAD, spreadHookSec } from "./hooks";
export type { MockCall } from "./call";

/** Synthetic usage: one token per four characters. */
export const MOCK_CHARS_PER_TOKEN = 4;
/** An image block's synthetic input tokens (≈ a 1568px render). */
export const MOCK_IMAGE_TOKENS = 1_600;
/** Served-by model on mock replies (`mock:<requested model>`), so AgentRun rows never pass for real calls. */
export const MOCK_MODEL_PREFIX = "mock:";

export interface MockLlmOptions {
  /** Default request model (ANTHROPIC_MODEL); defaults to DEFAULT_LLM_MODEL. */
  model?: string;
  /** MOCK_LLM_FAULTS syntax or parsed faults. */
  faults?: string | readonly MockFault[] | null;
  /** Artificial latency per call, so a local demo shows progress arriving over time. */
  delayMs?: number;
}

/** A fixture bound to one call's input. */
interface BoundFixture {
  /** The piece of work this call is about; fault counts are kept per subject. */
  subject: string;
  build(): object;
  /** The output with a banned word in it; null when the fixture can't express that fault. */
  withBannedWord(): object | null;
  /** A valid but negative verdict; null when the fixture has none. */
  weak(): object | null;
  /** The stand-in for Claude's summarized thinking behind `output` (see thinking.ts). */
  narrate(output: object): string;
}

function fixture<I>(
  schema: z.ZodType<I>,
  spec: {
    subject(input: I): unknown;
    build(input: I, call: MockCall): object;
    banned?(input: I, call: MockCall): object | null;
    weak?(input: I, call: MockCall): object | null;
    narrate(input: I, output: object): string;
  },
): (rawInput: unknown, call: MockCall) => BoundFixture {
  return (rawInput, call) => {
    const input = schema.parse(rawInput);
    return {
      subject: String(hashOf(spec.subject(input))),
      build: () => spec.build(input, call),
      withBannedWord: () => spec.banned?.(input, call) ?? null,
      weak: () => spec.weak?.(input, call) ?? null,
      narrate: (output) => spec.narrate(input, output),
    };
  };
}

/** One post's work, stable across its revisions (so a retried post doesn't fault again). */
function postSubject(input: { brief: Brief; post: PostContext }): unknown {
  const { brief, post } = input;
  return {
    clientId: brief.clientId,
    title: brief.title,
    window: brief.window,
    post: [post.ref, post.type, post.targetDate],
  };
}

const FIXTURES: Readonly<Record<string, (rawInput: unknown, call: MockCall) => BoundFixture>> = {
  "MANAGER.intake": fixture(ManagerIntakeInput, {
    subject: (input) => input,
    build: mockIntake,
    narrate: narrateIntake,
  }),
  "MANAGER.plan": fixture(ManagerPlanInput, {
    subject: (input) => input,
    build: mockPlan,
    narrate: narratePlan,
  }),
  "MANAGER.qa": fixture(ManagerQaInput, {
    subject: postSubject,
    build: mockQa,
    weak: mockWeakQa,
    narrate: narrateQa,
  }),
  "MANAGER.profile": fixture(ManagerProfileInput, {
    subject: profileSubject,
    build: mockProfile,
    narrate: narrateProfile,
  }),
  "COPYWRITER.write": fixture(CopywriterInput, {
    subject: postSubject,
    build: mockCopy,
    banned: mockCopyWithBannedWord,
    narrate: narrateCopy,
  }),
  "VISUAL_DIRECTOR.direct": fixture(VisualDirectInput, {
    subject: visualDirectSubject,
    build: mockVisualDirect,
    banned: mockVisualDirectWithBannedWord,
    narrate: narrateDirect,
  }),
  "VISUAL_DIRECTOR.review": fixture(VisualReviewInput, {
    subject: visualReviewSubject,
    build: mockVisualReview,
    weak: mockWeakVisualReview,
    narrate: narrateReview,
  }),
  "ADAPTER.adapt": fixture(AdapterInput, {
    subject: adapterSubject,
    build: mockAdapt,
    banned: mockAdaptWithBannedWord,
    narrate: narrateAdapt,
  }),
  "PUBLISHER.schedule": fixture(PublisherInput, {
    subject: publisherSubject,
    build: mockPublisherSchedule,
    narrate: narrateSchedule,
  }),
  "STRATEGIST.plan": fixture(StrategistInput, {
    subject: strategistSubject,
    build: mockStrategy,
    narrate: narrateStrategy,
  }),
  "ANALYST.weekly": fixture(AnalystInput, {
    subject: analystSubject,
    build: mockAnalysis,
    narrate: narrateAnalysis,
  }),
  "VISUAL_DIRECTOR.clips": fixture(ClipsPickInput, {
    subject: clipsSubject,
    build: mockClipsPick,
    narrate: narrateClips,
  }),
  "ANALYST.report": fixture(ReportInput, {
    subject: (input) => [input.client.id, input.periodStart, input.periodEnd],
    build: mockReport,
    narrate: narrateReport,
  }),
  "MEDIA_BUYER.plan": fixture(MediaPlanInput, {
    subject: mediaPlanSubject,
    build: mockMediaPlan,
    narrate: narrateMediaPlan,
  }),
  // Layer 3 (ADR-0005): the Designer.
  "VISUAL_DIRECTOR.design": fixture(DesignInput, {
    subject: designSubject,
    build: mockDesign,
    banned: mockDesignWithBannedWord,
    narrate: narrateDesign,
  }),
  "VISUAL_DIRECTOR.designReview": fixture(DesignReviewInput, {
    subject: designReviewSubject,
    build: mockDesignReview,
    weak: mockWeakDesignReview,
    narrate: narrateDesignReview,
  }),
  // Roadmap item 2: the client onboarding agent (pictures reach the fixture through MockCall.images).
  "MANAGER.onboard": fixture(ManagerOnboardInput, {
    subject: onboardSubject,
    build: mockOnboard,
    narrate: narrateOnboard,
  }),
  // Roadmap item 6: teach the team.
  "MANAGER.teach": fixture(TeachInput, {
    subject: teachSubject,
    build: mockTeach,
    narrate: narrateTeach,
  }),
  "MANAGER.logo": fixture(LogoInput, {
    subject: logoSubject,
    build: mockLogo,
    narrate: narrateLogo,
  }),
  "MANAGER.steer": fixture(SteerInput, {
    subject: steerSubject,
    build: mockSteer,
    narrate: narrateSteer,
  }),
  "MANAGER.answer": fixture(AnswerInput, {
    subject: answerSubject,
    build: mockAnswer,
    narrate: narrateAnswer,
  }),
  "MANAGER.read": fixture(ReadInput, {
    subject: readSubject,
    build: mockRead,
    narrate: narrateRead,
  }),
  "MANAGER.improve": fixture(ImproveInput, {
    subject: improveSubject,
    build: mockImprove,
    narrate: narrateImprove,
  }),
};

/** Keys MockLlm can answer. */
export const MOCK_FIXTURE_KEYS = Object.keys(FIXTURES);

/** Drops the first field, so the reply fails the contract with a precise zod issue. */
function breakContract(output: object): object {
  const [first, ...rest] = Object.entries(output);
  return first ? Object.fromEntries(rest) : { unexpected: true };
}

interface Reply {
  text: string;
  /** The output the text was written from; null for a refusal. */
  value: object | null;
  stopReason: LlmStopReason;
  refusal: LlmRefusal | null;
}

function reply(bound: BoundFixture, fault: MockFaultKind | null): Reply {
  const ok = (value: object): Reply => ({
    text: JSON.stringify(value),
    value,
    stopReason: "end_turn",
    refusal: null,
  });
  switch (fault) {
    case null:
      return ok(bound.build());
    case "invalid":
      return ok(breakContract(bound.build()));
    case "banned":
      // Without a banned word to use (or a fixture that checks them) the fault still bites.
      return ok(bound.withBannedWord() ?? breakContract(bound.build()));
    case "weak":
      return ok(bound.weak() ?? bound.build());
    case "truncated": {
      const value = bound.build();
      const full = JSON.stringify(value);
      return {
        text: full.slice(0, Math.ceil(full.length / 2)),
        value,
        stopReason: "max_tokens",
        refusal: null,
      };
    }
    case "refusal":
      return {
        text: "",
        value: null,
        stopReason: "refusal",
        refusal: { category: null, explanation: "MockLlm refusal fault (MOCK_LLM_FAULTS)." },
      };
  }
}

/** At most this many streamed pieces per kind, so a long reply doesn't turn into thousands of frames. */
const MAX_PIECES = 48;

/** A few words per piece (whitespace kept), the way thinking arrives. */
function wordPieces(text: string): string[] {
  const words = text.match(/\S+\s*/g) ?? [];
  const per = Math.max(3, Math.ceil(words.length / MAX_PIECES));
  const pieces: string[] = [];
  for (let i = 0; i < words.length; i += per) pieces.push(words.slice(i, i + per).join(""));
  return pieces;
}

/** Even slices of the JSON reply. */
function charPieces(text: string): string[] {
  const size = Math.max(32, Math.ceil(text.length / MAX_PIECES));
  const pieces: string[] = [];
  for (let i = 0; i < text.length; i += size) pieces.push(text.slice(i, i + size));
  return pieces;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Plays the thinking, then the text, through onDelta, spread evenly over delayMs. */
async function stream(
  onDelta: (delta: LlmDelta) => void,
  thinking: string,
  text: string,
  delayMs: number,
): Promise<void> {
  const deltas: LlmDelta[] = [
    ...wordPieces(thinking).map((piece): LlmDelta => ({ kind: "thinking", text: piece })),
    ...charPieces(text).map((piece): LlmDelta => ({ kind: "text", text: piece })),
  ];
  if (deltas.length === 0) {
    if (delayMs > 0) await sleep(delayMs);
    return;
  }
  const pause = delayMs / deltas.length;
  for (const delta of deltas) {
    if (pause > 0) await sleep(pause);
    onDelta(delta);
  }
}

function inputChars(request: LlmRequest): number {
  let chars = 0;
  for (const block of request.system) chars += block.text.length;
  for (const message of request.messages) {
    if (typeof message.content === "string") {
      chars += message.content.length;
      continue;
    }
    for (const block of message.content) {
      chars += block.type === "text" ? block.text.length : MOCK_IMAGE_TOKENS * MOCK_CHARS_PER_TOKEN;
    }
  }
  return chars;
}

/**
 * The deterministic LlmClient (DESIGN §C): fixtures keyed by `agent.action` and seeded from the
 * input, fault injection per subject, synthetic usage of chars/4. It goes through the same runner
 * path as the Anthropic client, max_tokens truncation included.
 */
export class MockLlm implements LlmClient {
  readonly provider = "mock" as const;
  readonly model: string;
  readonly faults: readonly MockFault[];
  private readonly faultsError: Error | null;
  private readonly delayMs: number;
  private readonly calls = new Map<string, number>();

  constructor(options: MockLlmOptions = {}) {
    this.model = options.model ?? DEFAULT_LLM_MODEL;
    this.delayMs = Math.max(0, options.delayMs ?? 0);
    let faults: readonly MockFault[] = [];
    let faultsError: Error | null = null;
    if (typeof options.faults === "string") {
      try {
        faults = parseMockFaults(options.faults);
      } catch (error) {
        // Reported on the first call instead: every process builds its client at boot and must not crash.
        faultsError = error instanceof Error ? error : new Error(String(error));
      }
    } else if (options.faults) {
      faults = [...options.faults];
    }
    this.faults = faults;
    this.faultsError = faultsError;
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    if (this.faultsError) throw this.faultsError;
    const started = performance.now();

    const key = `${request.meta.agent}.${request.meta.action}`;
    const bind = FIXTURES[key];
    if (!bind) throw new Error(`MockLlm has no fixture for ${key}`);
    const bound = bind(request.meta.input, mockCallOf(request));
    const counterKey = `${key}#${bound.subject}`;
    const callIndex = this.calls.get(counterKey) ?? 0;
    this.calls.set(counterKey, callIndex + 1);

    const { refusal, value, ...generated } = reply(bound, faultAt(this.faults, key, callIndex));
    let { text, stopReason } = generated;
    const budgetChars = request.maxTokens * MOCK_CHARS_PER_TOKEN;
    if (stopReason !== "refusal" && text.length > budgetChars) {
      text = text.slice(0, budgetChars);
      stopReason = "max_tokens";
    }
    const thinking = value ? bound.narrate(value) : "";

    // The latency is spent streaming when someone is watching, so the reply arrives over time.
    if (request.onDelta) await stream(request.onDelta, thinking, text, this.delayMs);
    else if (this.delayMs > 0) await sleep(this.delayMs);

    return {
      text,
      thinking,
      stopReason,
      refusal,
      usage: {
        inputTokens: Math.ceil(inputChars(request) / MOCK_CHARS_PER_TOKEN),
        // The narrative is a stand-in, so it stays out of usage (budgets and estimates are unchanged).
        outputTokens: Math.ceil(text.length / MOCK_CHARS_PER_TOKEN),
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      model: `${MOCK_MODEL_PREFIX}${request.model}`,
      latencyMs: Math.round(performance.now() - started),
    };
  }

  /** Forgets how many faults each subject has already received. */
  resetFaults(): void {
    this.calls.clear();
  }
}
