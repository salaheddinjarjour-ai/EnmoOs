import { describe, expect, it } from "vitest";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
  CLIP_LIMITS,
  ClipsPickOutput,
  resolveClipPicks,
  transcriptSentences,
  type ClipsPickInput,
  type TranscriptSegment,
} from "@enmo/shared";
import {
  MOCK_FIXTURE_KEYS,
  MockLlm,
  getAgentDefinition,
  runAgent,
  validateClipsPick,
  visualDirectorClips,
} from "../src";
import { recordingHooks } from "./fixtures";

const WORD_MS = 400;
const PAUSE_MS = 300;

function segment(text: string, startMs: number): TranscriptSegment {
  const spoken = text.split(" ");
  return {
    startMs,
    endMs: startMs + spoken.length * WORD_MS,
    text,
    words: spoken.map((word, i) => ({
      text: word,
      startMs: startMs + i * WORD_MS,
      endMs: startMs + (i + 1) * WORD_MS,
    })),
  };
}

/** `count` sentences, each a segment with timed words and a 300 ms pause after. */
function transcript(count: number, sentence: (i: number) => string): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    const next = segment(sentence(i), at);
    segments.push(next);
    at = next.endMs + PAUSE_MS;
  }
  return segments;
}

const english = (i: number) =>
  `sentence ${i} is about how the new menu was planned, tested and priced.`;
const arabic = (i: number) =>
  `الجملة ${i} تتحدث عن كيف تم تخطيط القائمة الجديدة واختبارها وتسعيرها بعناية.`;

function input(
  segments: TranscriptSegment[],
  overrides: Partial<ClipsPickInput["client"]> = {},
): ClipsPickInput {
  const sentences = transcriptSentences(segments);
  return {
    client: { name: "Qahwa House", bannedWords: [], ...overrides },
    upload: {
      fileName: "interview.mp4",
      durationMs: sentences[sentences.length - 1]!.endMs,
      language: "en",
      note: "The owner talks about the new menu.",
    },
    limits: { minMs: CLIP_LIMITS.minMs, maxMs: CLIP_LIMITS.maxMs, maxClips: CLIP_LIMITS.maxClips },
    sentences: sentences.map(({ index, startMs, endMs, text }) => ({
      index,
      startMs,
      endMs,
      text,
    })),
  };
}

describe("VISUAL_DIRECTOR.clips", () => {
  it("is registered with a strict structured-output schema and the banned words as its brand block", () => {
    expect(getAgentDefinition("VISUAL_DIRECTOR.clips")).toBe(visualDirectorClips);
    expect(MOCK_FIXTURE_KEYS).toContain("VISUAL_DIRECTOR.clips");
    expect(zodOutputFormat(ClipsPickOutput).schema).toMatchObject({
      type: "object",
      additionalProperties: false,
    });
    const block = visualDirectorClips.brandBlock(
      input(transcript(8, english), { bannedWords: ["cheap"] }),
    );
    expect(block).toContain("Qahwa House");
    expect(block).toContain("- cheap");
    expect(visualDirectorClips.systemPrompt).not.toContain("Qahwa");
  });

  it("hands the model numbered sentences with their times and the limits, never asks it for a time", () => {
    const message = visualDirectorClips.userMessage(input(transcript(8, english))) as string;
    expect(message).toContain("Limits: each clip between 15000 ms and 60000 ms, at most 8 clips.");
    expect(message).toContain("0 [0-5200] sentence 0 is about how the new menu was planned");
    expect(message).toContain("The owner talks about the new menu.");
    expect(visualDirectorClips.systemPrompt).toMatch(/Never write a time/);
  });

  it.each([
    ["English", english],
    ["Arabic", arabic],
  ])(
    "MockLlm proposes %s clips that never overlap, stay inside the footage and sit on sentence boundaries",
    async (_name, sentence) => {
      const request = input(transcript(60, sentence));
      const { output, attempts } = await runAgent(visualDirectorClips, request, {
        llm: new MockLlm(),
        ...recordingHooks(),
      });
      expect(attempts).toBe(1);
      expect(output.clips.length).toBeGreaterThan(1);
      expect(validateClipsPick(output, request)).toEqual([]);

      const clips = resolveClipPicks(
        output.clips,
        request.sentences,
        request.limits,
        request.upload.durationMs,
      );
      expect(clips).toHaveLength(output.clips.length);
      const starts = new Set(request.sentences.map((s) => s.startMs));
      const ends = new Set(request.sentences.map((s) => s.endMs));
      clips.forEach((clip, i) => {
        expect(clip.rank).toBe(i + 1);
        expect(starts.has(clip.startMs)).toBe(true);
        expect(ends.has(clip.endMs)).toBe(true);
        expect(clip.endMs).toBeLessThanOrEqual(request.upload.durationMs);
        expect(clip.endMs - clip.startMs).toBeGreaterThanOrEqual(CLIP_LIMITS.minMs);
        expect(clip.endMs - clip.startMs).toBeLessThanOrEqual(CLIP_LIMITS.maxMs);
        for (const other of clips.slice(i + 1)) {
          expect(clip.startMs < other.endMs && other.startMs < clip.endMs).toBe(false);
        }
      });
    },
  );

  it("is deterministic and finds nothing in a recording shorter than a clip", async () => {
    const long = input(transcript(40, english));
    const run = () =>
      runAgent(visualDirectorClips, long, { llm: new MockLlm(), ...recordingHooks() });
    expect((await run()).output).toEqual((await run()).output);

    const short = input(transcript(2, english));
    const { output } = await runAgent(visualDirectorClips, short, {
      llm: new MockLlm(),
      ...recordingHooks(),
    });
    expect(output.clips).toEqual([]);
  });

  it("keeps a banned word out of the mock's titles and hooks, even when the speaker said it", async () => {
    const request = input(transcript(40, english), { bannedWords: ["menu"] });
    const { output } = await runAgent(visualDirectorClips, request, {
      llm: new MockLlm(),
      ...recordingHooks(),
    });
    expect(output.clips.length).toBeGreaterThan(0);
    expect(JSON.stringify(output)).not.toMatch(/menu/i);
  });
});

describe("validateClipsPick", () => {
  const request = input(transcript(40, english));
  const pick = (startSentence: number, endSentence: number) => ({
    startSentence,
    endSentence,
    title: "The menu",
    hook: "Sentence one",
    score: 8,
    reason: "It stands alone.",
  });

  it("accepts clips that fit and refuses the ones that do not, saying which and why", () => {
    expect(validateClipsPick({ clips: [pick(0, 4), pick(6, 10)] }, request)).toEqual([]);

    const issues = validateClipsPick(
      {
        clips: [
          pick(0, 4),
          pick(3, 8), // overlaps the first
          pick(10, 11), // too short
          pick(12, 40), // no sentence 40
          pick(20, 19), // backwards
          pick(15, 39), // too long (over a minute)
        ],
      },
      request,
    );
    expect(issues.map((issue) => issue.path)).toEqual([
      "clips[1]",
      "clips[2]",
      "clips[3]",
      "clips[4]",
      "clips[5]",
    ]);
    expect(issues[0]!.message).toMatch(/overlap/);
    expect(issues[1]!.message).toMatch(/at least 15 s/);
    expect(issues[2]!.message).toMatch(/no sentence 40/);
    expect(issues[3]!.message).toMatch(/before it starts/);
    expect(issues[4]!.message).toMatch(/at most 60 s/);
  });

  it("limits how many clips, and flags a banned word in the title, hook or reason", () => {
    const crowded = { ...request, limits: { ...request.limits, maxClips: 1 } };
    expect(
      validateClipsPick({ clips: [pick(0, 4), pick(6, 10)] }, crowded).map((issue) => issue.path),
    ).toEqual(["clips"]);

    const banned = { ...request, client: { ...request.client, bannedWords: ["stands"] } };
    const issues = validateClipsPick({ clips: [pick(0, 4)] }, banned);
    expect(issues.map((issue) => issue.path)).toEqual(["clips[0].reason"]);
    expect(issues[0]!.message).toContain('"stands"');
  });
});
