/*
 * Model pricing, in one place. Used for plan estimates (task-graph.ts), the TokenUsage.costUsdMicros
 * ledger and the budget meter. The daily cap itself is counted in tokens, not dollars.
 */

/** Claude Sonnet 5.5: claude-sonnet-5 is a legacy model now, at the same price. */
export const DEFAULT_LLM_MODEL = "claude-sonnet-5-5";

/** Reads each message and improves a request while a person waits: the small, fast model. */
export const DEFAULT_READER_MODEL = "claude-haiku-5-5";

/** USD per million tokens. */
export interface ModelPricing {
  input: number;
  output: number;
  /** Prompt-cache reads (0.1× input). */
  cacheRead: number;
  /** Prompt-cache writes with the default 5-minute TTL (1.25× input). */
  cacheWrite: number;
}

/** Claude Sonnet 5 and 5.5 list prices (Anthropic API, 2026): $2 in / $10 out per MTok. */
export const SONNET_5_PRICING: Readonly<ModelPricing> = Object.freeze({
  input: 2,
  output: 10,
  cacheRead: 0.2,
  cacheWrite: 2.5,
});

/** Claude Opus 5.5 list prices (Anthropic API, 2026): $4 in / $20 out per MTok. */
export const OPUS_5_5_PRICING: Readonly<ModelPricing> = Object.freeze({
  input: 4,
  output: 20,
  cacheRead: 0.2,
  cacheWrite: 5,
});

/** Claude Haiku 5.5 list prices (Anthropic API, 2026), for prompts up to 100K tokens. */
export const HAIKU_5_5_PRICING: Readonly<ModelPricing> = Object.freeze({
  input: 0.1,
  output: 0.5,
  cacheRead: 0.01,
  cacheWrite: 0.125,
});

const MODEL_PRICING: Readonly<Record<string, Readonly<ModelPricing>>> = {
  "claude-sonnet-5": SONNET_5_PRICING,
  "claude-sonnet-5-5": SONNET_5_PRICING,
  "claude-opus-5-5": OPUS_5_5_PRICING,
  "claude-haiku-5-5": HAIKU_5_5_PRICING,
};

/** Unknown models (and the mock) are priced as Sonnet 5, so estimates never read as free. */
export function pricingFor(model: string): Readonly<ModelPricing> {
  return MODEL_PRICING[model] ?? SONNET_5_PRICING;
}

/**
 * Token counts as the API bills them: `inputTokens` excludes cache reads and writes, which are
 * billed separately.
 */
export interface TokenCounts {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** Cost in integer micro-dollars (TokenUsage.costUsdMicros). $/MTok equals µ$/token. */
export function costUsdMicros(
  usage: TokenCounts,
  pricing: Readonly<ModelPricing> = SONNET_5_PRICING,
): number {
  return Math.round(
    usage.inputTokens * pricing.input +
      usage.outputTokens * pricing.output +
      usage.cacheReadTokens * pricing.cacheRead +
      usage.cacheWriteTokens * pricing.cacheWrite,
  );
}

export function costUsd(usage: TokenCounts, pricing?: Readonly<ModelPricing>): number {
  return costUsdMicros(usage, pricing) / 1_000_000;
}
