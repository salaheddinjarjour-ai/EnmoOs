import { describe, expect, it } from "vitest";
import {
  CLIP_LIMITS,
  ClipFileQuery,
  checkClipEdit,
  checkSentenceRange,
  cleanCaptionText,
  clipCaptionWords,
  clipFilePath,
  clipPosterPath,
  resolveClipPicks,
  snapToWords,
  transcriptSentences,
  type TranscriptSegment,
} from "../src";

const WORD_MS = 400;
const PAUSE_MS = 300;

/** One segment: the words of `text` timed back to back from `startMs`. */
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

/** `count` ten-word sentences, 4 s each with a 300 ms pause between: 4.3 s apart. */
function talk(
  count: number,
  line = "this is one sentence of ten words, all spoken clearly.",
): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  for (let i = 0; i < count; i++) {
    segments.push(segment(`${line.replace("one", String(i))}`, i * (10 * WORD_MS + PAUSE_MS)));
  }
  return segments;
}

describe("transcriptSentences", () => {
  it("ends a sentence at its closing mark, Latin or Arabic", () => {
    const sentences = transcriptSentences([
      segment("هل تعرف ما الفرق؟ سأخبرك الآن.", 0),
      segment("Then we begin! And end.", 10_000),
    ]);
    expect(sentences.map((s) => s.text)).toEqual([
      "هل تعرف ما الفرق؟",
      "سأخبرك الآن.",
      "Then we begin!",
      "And end.",
    ]);
  });

  it("ends a sentence at a pause when the speech-to-text left out the punctuation", () => {
    const sentences = transcriptSentences([
      {
        startMs: 0,
        endMs: 5_000,
        text: "first thought second thought",
        words: [
          { text: "first", startMs: 0, endMs: 400 },
          { text: "thought", startMs: 450, endMs: 900 },
          { text: "second", startMs: 2_500, endMs: 3_000 },
          { text: "thought", startMs: 3_050, endMs: 3_500 },
        ],
      },
    ]);
    expect(sentences.map((s) => [s.text, s.startMs, s.endMs])).toEqual([
      ["first thought", 0, 900],
      ["second thought", 2_500, 3_500],
    ]);
  });

  it("uses a segment without word timings as one unit, and never lets sentences overlap", () => {
    const sentences = transcriptSentences([
      { startMs: 0, endMs: 6_000, text: "No word times here", words: [] },
      { startMs: 5_500, endMs: 9_000, text: "And a second one", words: [] },
    ]);
    expect(sentences.map((s) => [s.index, s.startMs, s.endMs])).toEqual([
      [0, 0, 6_000],
      [1, 6_000, 9_000],
    ]);
  });

  it("cuts a speaker who never pauses at a word instead of running on", () => {
    const words = Array.from({ length: 80 }, (_, i) => ({
      text: `w${i}`,
      startMs: i * 400,
      endMs: i * 400 + 380,
    }));
    const sentences = transcriptSentences([
      { startMs: 0, endMs: 32_000, text: words.map((w) => w.text).join(" "), words },
    ]);
    expect(sentences.length).toBeGreaterThan(1);
    for (const sentence of sentences)
      expect(sentence.endMs - sentence.startMs).toBeLessThan(21_000);
  });
});

describe("checkSentenceRange", () => {
  const sentences = transcriptSentences(talk(30));
  const limits = { minMs: CLIP_LIMITS.minMs, maxMs: CLIP_LIMITS.maxMs };

  it("starts and ends on the sentences' own boundaries", () => {
    const check = checkSentenceRange(sentences, 2, 6, limits, null);
    expect(check).toEqual({
      ok: true,
      range: { startMs: sentences[2]!.startMs, endMs: sentences[6]!.endMs },
    });
  });

  it("refuses a missing sentence, a backwards range, and lengths outside the limits", () => {
    expect(checkSentenceRange(sentences, 2, 99, limits, null)).toMatchObject({ code: "BOUNDS" });
    expect(checkSentenceRange(sentences, 6, 2, limits, null)).toMatchObject({ code: "ORDER" });
    expect(checkSentenceRange(sentences, 2, 3, limits, null)).toMatchObject({ code: "SHORT" });
    expect(checkSentenceRange(sentences, 0, 20, limits, null)).toMatchObject({ code: "LONG" });
  });

  it("stays inside the footage: a small overrun is clamped, a large one refused", () => {
    const end = sentences[6]!.endMs;
    expect(checkSentenceRange(sentences, 2, 6, limits, end - 200)).toMatchObject({
      ok: true,
      range: { endMs: end - 200 },
    });
    expect(checkSentenceRange(sentences, 2, 6, limits, end - 5_000)).toMatchObject({
      code: "FOOTAGE",
    });
  });

  it("refuses a range that overlaps one already taken, and allows one that only touches", () => {
    const first = checkSentenceRange(sentences, 2, 6, limits, null);
    if (!first.ok) throw new Error("expected a range");
    expect(checkSentenceRange(sentences, 5, 9, limits, null, [first.range])).toMatchObject({
      code: "OVERLAP",
    });
    expect(checkSentenceRange(sentences, 7, 11, limits, null, [first.range])).toMatchObject({
      ok: true,
    });
  });
});

describe("resolveClipPicks", () => {
  const sentences = transcriptSentences(talk(60));
  const limits = { minMs: 15_000, maxMs: 60_000, maxClips: 3 };
  const pick = (startSentence: number, endSentence: number, score: number) => ({
    startSentence,
    endSentence,
    title: "A title",
    hook: "A hook",
    score,
    reason: "A reason",
  });

  it("drops what breaks a rule, ranks by score and never overlaps", () => {
    const clips = resolveClipPicks(
      [
        pick(0, 4, 6), // overlaps the stronger 3-8, so it is dropped
        pick(3, 8, 9),
        pick(10, 11, 8), // too short
        pick(20, 24, 7.26),
        pick(50, 99, 5), // no such sentence
        pick(30, 34, 15), // a score over 10 is capped
      ],
      sentences,
      { ...limits, maxClips: 5 },
      null,
    );
    expect(clips.map((c) => [c.rank, c.score])).toEqual([
      [1, 10],
      [2, 9],
      [3, 7.3],
    ]);
    for (const [i, clip] of clips.entries()) {
      for (const other of clips.slice(i + 1)) {
        expect(clip.startMs < other.endMs && other.startMs < clip.endMs).toBe(false);
      }
    }
  });

  it("starts and ends every clip on a sentence boundary, inside the footage and the limits", () => {
    const starts = new Set(sentences.map((s) => s.startMs));
    const ends = new Set(sentences.map((s) => s.endMs));
    const durationMs = sentences[sentences.length - 1]!.endMs;
    const clips = resolveClipPicks(
      [pick(0, 4, 9), pick(6, 10, 8), pick(12, 16, 7), pick(18, 22, 6)],
      sentences,
      limits,
      durationMs,
    );
    expect(clips).toHaveLength(3);
    for (const clip of clips) {
      expect(starts.has(clip.startMs)).toBe(true);
      expect(ends.has(clip.endMs)).toBe(true);
      expect(clip.endMs).toBeLessThanOrEqual(durationMs);
      expect(clip.endMs - clip.startMs).toBeGreaterThanOrEqual(limits.minMs);
      expect(clip.endMs - clip.startMs).toBeLessThanOrEqual(limits.maxMs);
    }
  });

  it("keeps the picker's order between equal scores and trims over-long text", () => {
    const clips = resolveClipPicks(
      [{ ...pick(0, 4, 7), title: "x".repeat(200) }, pick(8, 12, 7)],
      sentences,
      limits,
      null,
    );
    expect(clips.map((c) => c.startMs)).toEqual([sentences[0]!.startMs, sentences[8]!.startMs]);
    expect(Array.from(clips[0]!.title)).toHaveLength(CLIP_LIMITS.titleMaxChars);
    expect(clips[0]!.title.endsWith("…")).toBe(true);
  });
});

describe("clipCaptionWords", () => {
  const segments = talk(6);

  it("is exactly the transcript's words in the range, timed from the start of the clip", () => {
    const sentences = transcriptSentences(segments);
    const from = sentences[1]!;
    const to = sentences[3]!;
    const words = clipCaptionWords(segments, from.startMs, to.endMs);
    const expected = segments.slice(1, 4).flatMap((s) => s.words.map((w) => w.text));
    expect(words.map((w) => w.text)).toEqual(expected);
    expect(words[0]!.startMs).toBe(0);
    expect(words[words.length - 1]!.endMs).toBe(to.endMs - from.startMs);
    for (const [i, word] of words.slice(1).entries()) {
      expect(word.startMs).toBeGreaterThanOrEqual(words[i]!.startMs);
    }
  });

  it("collapses line breaks and control characters inside a word, and leaves out a word that is nothing else", () => {
    const dirty: TranscriptSegment = {
      startMs: 0,
      endMs: 4_000,
      text: "ignored",
      words: [
        { text: "hello\n[V4+ Styles]", startMs: 0, endMs: 400 },
        { text: "\r\n", startMs: 400, endMs: 800 },
        { text: "tab\there\u2028end\u0085x\u0000y\u007fz", startMs: 800, endMs: 1_200 },
        { text: "clean", startMs: 1_200, endMs: 1_600 },
      ],
    };
    expect(clipCaptionWords([dirty], 0, 4_000).map((w) => w.text)).toEqual([
      "hello [V4+ Styles]",
      "tab here end x y z",
      "clean",
    ]);
    // The same holds for a segment the provider gave no word timings for.
    const untimed = { startMs: 0, endMs: 3_000, text: "one\ntwo\u2029three\u0085four", words: [] };
    expect(clipCaptionWords([untimed], 0, 3_000).map((w) => w.text)).toEqual([
      "one",
      "two",
      "three",
      "four",
    ]);
    expect(cleanCaptionText("  a\n\r\nb ")).toBe("a b");
  });

  it("keeps Arabic words whole and in order", () => {
    const arabic = [
      segment("مرحبا بكم في متجرنا اليوم.", 0),
      segment("نعرض لكم المجموعة الجديدة.", 5_000),
    ];
    expect(clipCaptionWords(arabic, 0, 8_000).map((w) => w.text)).toEqual([
      "مرحبا",
      "بكم",
      "في",
      "متجرنا",
      "اليوم.",
      "نعرض",
      "لكم",
      "المجموعة",
      "الجديدة.",
    ]);
  });

  it("splits a segment the provider gave no word timings for, by word length, within the segment", () => {
    const words = clipCaptionWords(
      [{ startMs: 1_000, endMs: 5_000, text: "short and a considerably longer word", words: [] }],
      1_000,
      5_000,
    );
    expect(words.map((w) => w.text)).toEqual([
      "short",
      "and",
      "a",
      "considerably",
      "longer",
      "word",
    ]);
    expect(words[0]!.startMs).toBe(0);
    expect(words[words.length - 1]!.endMs).toBe(4_000);
    const lengths = words.map((w) => w.endMs - w.startMs);
    expect(lengths[3]!).toBeGreaterThan(lengths[1]!);
  });

  it("leaves out a word whose middle falls outside the clip", () => {
    const words = clipCaptionWords(segments, 1_000, 2_000);
    // The words at 800-1200, 1200-1600 and 1600-2000 are in; 400-800 and 2000-2400 are out.
    expect(words.map((w) => w.text)).toEqual(segments[0]!.words.slice(2, 5).map((w) => w.text));
    expect(words[0]!.startMs).toBe(0);
    expect(words[words.length - 1]!.endMs).toBe(1_000);
  });
});

describe("editing a clip's range", () => {
  const segments = talk(30);
  const sentences = transcriptSentences(segments);

  it("moves a start or end that falls inside a word to the word's edge", () => {
    expect(snapToWords(segments, { startMs: 450, endMs: 5_000 })).toEqual({
      startMs: 400,
      endMs: 5_100,
    });
    // In a silence, or exactly on an edge, it stays.
    expect(snapToWords(segments, { startMs: 4_050, endMs: 4_300 })).toEqual({
      startMs: 4_050,
      endMs: 4_300,
    });
  });

  it("accepts a trim within the edit limits and refuses the rest", () => {
    const a = sentences[0]!;
    const taken = [{ startMs: sentences[10]!.startMs, endMs: sentences[12]!.endMs }];
    expect(
      checkClipEdit(segments, { startMs: a.startMs, endMs: a.startMs + 10_000 }, null, taken),
    ).toMatchObject({ ok: true });
    expect(checkClipEdit(segments, { startMs: 9_000, endMs: 4_000 }, null, taken)).toMatchObject({
      code: "ORDER",
    });
    expect(checkClipEdit(segments, { startMs: 0, endMs: 1_000 }, null, taken)).toMatchObject({
      code: "SHORT",
    });
    expect(checkClipEdit(segments, { startMs: 0, endMs: 95_000 }, null, taken)).toMatchObject({
      code: "LONG",
    });
    expect(checkClipEdit(segments, { startMs: 0, endMs: 10_000 }, 5_000, taken)).toMatchObject({
      code: "FOOTAGE",
    });
    expect(
      checkClipEdit(
        segments,
        { startMs: taken[0]!.startMs - 5_000, endMs: taken[0]!.startMs + 5_000 },
        null,
        taken,
      ),
    ).toMatchObject({ code: "OVERLAP" });
  });
});

describe("a clip's file", () => {
  it("and its poster are addressed by API paths, never a storage link", () => {
    expect(clipFilePath("cmclip000000000000000000a")).toBe(
      "/v1/clips/cmclip000000000000000000a/file",
    );
    expect(clipPosterPath("cmclip000000000000000000a")).toBe(
      "/v1/clips/cmclip000000000000000000a/poster",
    );
    expect(clipFilePath("a/b")).toBe("/v1/clips/a%2Fb/file");
  });

  it("takes the screen's client and ?download=1", () => {
    expect(ClipFileQuery.parse({})).toEqual({ download: false });
    expect(ClipFileQuery.parse({ download: "1", clientId: "c1" })).toEqual({
      download: true,
      clientId: "c1",
    });
    expect(ClipFileQuery.safeParse({ download: "perhaps" }).success).toBe(false);
  });
});
