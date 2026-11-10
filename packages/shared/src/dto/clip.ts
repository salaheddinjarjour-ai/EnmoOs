import { z } from "zod";
import { ClipStatus, Platform, PostStatus } from "../enums";
import { Id, IsoDateTime } from "./common";
import { PostDto } from "./post";
import type { TranscriptSegment } from "./upload";

/*
 * Clip candidates cut from footage (Phase 2, unit G). A transcribed upload is read by
 * VISUAL_DIRECTOR.clips, which proposes ranked stretches; the team previews each straight from the
 * source, trims it, keeps or drops it, and a kept clip is rendered as a captioned 9:16 short. The
 * numbers (where a clip starts and ends, how long it runs, which words it shows) are worked out
 * here from the transcript, never taken from the model.
 */

export const CLIP_LIMITS = {
  /** A proposed clip runs 15 to 60 seconds. */
  minMs: 15_000,
  maxMs: 60_000,
  /** How many the picker may propose for one upload. */
  maxClips: 8,
  /** The team may trim a clip beyond what the picker proposes, within these. */
  editMinMs: 3_000,
  editMaxMs: 90_000,
  titleMaxChars: 80,
  hookMaxChars: 160,
  reasonMaxChars: 280,
} as const;

/** Rendered clips are cut at this frame rate; "within a frame" means within 1/CLIP_FPS seconds. */
export const CLIP_FPS = 30;

/** The post a clip became: enough for the clip's card to say where it stands and link to it. */
export const ClipPostRef = z.object({
  id: Id,
  /** "p3": its number in its campaign. */
  ref: z.string(),
  status: PostStatus,
  campaignId: Id,
});
export type ClipPostRef = z.infer<typeof ClipPostRef>;

/** What a clip post's video Asset keeps in `params.fromClip`, so the clip's post can be found. */
export const ClipAssetSource = z.object({
  clipId: Id,
  uploadId: Id,
  startMs: z.int().min(0).optional(),
  endMs: z.int().min(0).optional(),
});
export type ClipAssetSource = z.infer<typeof ClipAssetSource>;

export const ClipCandidateDto = z.object({
  id: Id,
  uploadId: Id,
  clientId: Id,
  /** 1 is the strongest candidate. */
  rank: z.int().min(1),
  startMs: z.int().min(0),
  endMs: z.int().min(0),
  title: z.string(),
  /** The line the clip opens on. */
  hook: z.string(),
  /** Why this stretch works as a short. */
  reason: z.string(),
  /** 0 to 10, the picker's own estimate. */
  score: z.number(),
  status: ClipStatus,
  /** The API path that serves the rendered 9:16 file once READY (clipFilePath); never a storage link. */
  url: z.string().nullable(),
  /** The API path of its poster frame once READY (clipPosterPath). */
  posterUrl: z.string().nullable(),
  durationSec: z.number().nullable(),
  bytes: z.int().nullable(),
  error: z.string().nullable(),
  /**
   * Who wrote the transcript the clip was found in (TranscriptDto.provider), kept when the
   * recording is transcribed again: "mock" means its words and times were invented. Null when not
   * known; absent from an older API.
   */
  transcriptProvider: z.string().nullable().optional(),
  /** The clip's live post, once it was made a post; null before. */
  post: ClipPostRef.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type ClipCandidateDto = z.infer<typeof ClipCandidateDto>;

/**
 * POST /v1/clips/:id/post: the campaign the post goes in, the platforms it goes to (the client's
 * own) and the caption. The caption is checked like any copy (empty, too long, banned words) and
 * answered with a 422; the body limit only keeps the request small.
 */
export const CLIP_POST_CAPTION_BODY_MAX = 10_000;
export const CreateClipPostBody = z.object({
  campaignId: Id,
  platforms: z.array(Platform).min(1).max(3),
  caption: z.string().max(CLIP_POST_CAPTION_BODY_MAX),
});
export type CreateClipPostBody = z.infer<typeof CreateClipPostBody>;

export const ClipPostResponse = z.object({ post: PostDto, clip: ClipCandidateDto });
export type ClipPostResponse = z.infer<typeof ClipPostResponse>;

/** Where the last "find clips" for an upload stands; null when none was asked for. */
export const ClipPickState = z.object({
  state: z.enum(["QUEUED", "RUNNING", "DONE", "FAILED"]),
  /** What went wrong, or "No clips found" when a finished search came back empty. */
  message: z.string().nullable(),
});
export type ClipPickState = z.infer<typeof ClipPickState>;

export const ClipListQuery = z.object({
  uploadId: Id,
  /** The client the screen is showing, so an upload from another client is a 404. */
  clientId: Id.optional(),
  includeDismissed: z.stringbool().default(false),
});
export type ClipListQuery = z.infer<typeof ClipListQuery>;

export const ClipListResponse = z.object({
  /** Best first (by rank). */
  items: z.array(ClipCandidateDto),
  pick: ClipPickState.nullable(),
  /** False when this server has no video engine (no ffmpeg): clips can be chosen but not rendered. */
  canRender: z.boolean(),
  /** Why not, in a sentence the team can read; null when canRender. */
  renderNote: z.string().nullable(),
});
export type ClipListResponse = z.infer<typeof ClipListResponse>;

/** Detail routes take the client the screen is showing, as the upload routes do. */
export const ClipDetailQuery = z.object({ clientId: Id.optional() });
export type ClipDetailQuery = z.infer<typeof ClipDetailQuery>;

/** GET /v1/clips/:id/file: `?download=1` asks the browser to save it instead of playing it. */
export const ClipFileQuery = ClipDetailQuery.extend({ download: z.stringbool().default(false) });
export type ClipFileQuery = z.infer<typeof ClipFileQuery>;

/**
 * Where a rendered clip's bytes (ClipCandidateDto.url) and its poster frame (posterUrl) are served.
 * Clips are private until a later step makes one into a post: no storage link, only these API
 * paths, which need a signed-in team member.
 */
export function clipFilePath(id: string): string {
  return `/v1/clips/${encodeURIComponent(id)}/file`;
}
export function clipPosterPath(id: string): string {
  return `/v1/clips/${encodeURIComponent(id)}/poster`;
}

/** POST /v1/clips/find and /v1/clips/render: which upload's clips. */
export const ClipUploadBody = z.object({ uploadId: Id, clientId: Id.optional() });
export type ClipUploadBody = z.infer<typeof ClipUploadBody>;

/** PATCH /v1/clips/:id: a new start and end (in ms of the source), and optionally a new title. */
export const EditClipBody = z.object({
  startMs: z.int().min(0),
  endMs: z.int().min(0),
  title: z.string().trim().min(1).max(CLIP_LIMITS.titleMaxChars).optional(),
});
export type EditClipBody = z.infer<typeof EditClipBody>;

/* ── Sentences ── */

/** A sentence of the transcript, with the timings clips snap to. */
export interface TranscriptSentence {
  index: number;
  startMs: number;
  endMs: number;
  text: string;
}

/** Text that ends a sentence (Latin and Arabic marks), allowing a closing quote or bracket. */
const SENTENCE_END = /[.!?…؟۔]["'”’)\]»]*$/u;
/** A silence this long ends a sentence even without a mark (speech-to-text often drops them). */
export const SENTENCE_PAUSE_MS = 700;
/** No sentence runs longer than this: a speaker who never pauses is cut at a word. */
export const SENTENCE_MAX_MS = 20_000;

interface Token {
  startMs: number;
  endMs: number;
  text: string;
  /** A whole segment the provider gave no word timings for: the finest boundary known. */
  whole: boolean;
}

function tokensOf(segments: readonly TranscriptSegment[]): Token[] {
  const tokens: Token[] = [];
  for (const segment of [...segments].sort((a, b) => a.startMs - b.startMs)) {
    const words = segment.words.filter((word) => word.text.trim() !== "");
    if (words.length > 0) {
      for (const word of words) {
        tokens.push({
          startMs: word.startMs,
          endMs: Math.max(word.endMs, word.startMs),
          text: word.text.trim(),
          whole: false,
        });
      }
    } else if (segment.text.trim() !== "") {
      tokens.push({
        startMs: segment.startMs,
        endMs: Math.max(segment.endMs, segment.startMs),
        text: segment.text.trim(),
        whole: true,
      });
    }
  }
  return tokens;
}

/**
 * The transcript as sentences. A sentence ends at a closing mark (. ! ? … ؟ ۔), at a pause of
 * SENTENCE_PAUSE_MS, after a segment that has no word timings, or at SENTENCE_MAX_MS. Sentences
 * never overlap: a start that falls inside the one before is moved to its end.
 */
export function transcriptSentences(segments: readonly TranscriptSegment[]): TranscriptSentence[] {
  const tokens = tokensOf(segments);
  const sentences: TranscriptSentence[] = [];
  let current: Token[] = [];
  let floor = 0;
  const close = () => {
    if (current.length === 0) return;
    const startMs = Math.max(current[0]!.startMs, floor);
    const endMs = Math.max(current[current.length - 1]!.endMs, startMs);
    sentences.push({
      index: sentences.length,
      startMs,
      endMs,
      text: current.map((token) => token.text).join(" "),
    });
    floor = endMs;
    current = [];
  };
  tokens.forEach((token, i) => {
    current.push(token);
    const next = tokens[i + 1];
    if (
      token.whole ||
      SENTENCE_END.test(token.text) ||
      !next ||
      next.startMs - token.endMs >= SENTENCE_PAUSE_MS ||
      token.endMs - current[0]!.startMs >= SENTENCE_MAX_MS
    ) {
      close();
    }
  });
  return sentences;
}

/* ── Turning the picker's choice into clips ── */

export interface ClipRange {
  startMs: number;
  endMs: number;
}

export interface ClipPickLimits {
  minMs: number;
  maxMs: number;
  maxClips: number;
}

/** How far past the end of the file a transcript's last timing may run before a clip is refused. */
const FOOTAGE_END_SLACK_MS = 1_000;

export function rangesOverlap(a: ClipRange, b: ClipRange): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs;
}

export type ClipRangeCheck =
  { ok: true; range: ClipRange } | { ok: false; code: ClipRangeProblem; reason: string };

export type ClipRangeProblem = "BOUNDS" | "ORDER" | "SHORT" | "LONG" | "FOOTAGE" | "OVERLAP";

function seconds(ms: number): string {
  return (ms / 1000).toFixed(1);
}

/**
 * Whether sentences `first` to `last` (inclusive) make a clip: both exist, they run in order, the
 * stretch is inside the file (`durationMs`, when the upload's length is known), within the length
 * limits and clear of every range in `taken`. On success the range is the sentences' own start
 * and end, so a clip always starts and ends on a sentence boundary.
 */
export function checkSentenceRange(
  sentences: readonly TranscriptSentence[],
  first: number,
  last: number,
  limits: Pick<ClipPickLimits, "minMs" | "maxMs">,
  durationMs: number | null,
  taken: readonly ClipRange[] = [],
): ClipRangeCheck {
  const from = sentences[first];
  const to = sentences[last];
  if (!from || !to) {
    return {
      ok: false,
      code: "BOUNDS",
      reason: `There is no sentence ${!from ? first : last}; sentences run from 0 to ${sentences.length - 1}.`,
    };
  }
  if (last < first) {
    return {
      ok: false,
      code: "ORDER",
      reason: `The clip ends at sentence ${last}, before it starts at ${first}.`,
    };
  }
  let endMs = to.endMs;
  if (durationMs !== null && endMs > durationMs) {
    if (endMs - durationMs > FOOTAGE_END_SLACK_MS || from.startMs >= durationMs) {
      return {
        ok: false,
        code: "FOOTAGE",
        reason: `Sentences ${first} to ${last} run to ${endMs} ms, past the end of the footage at ${durationMs} ms.`,
      };
    }
    endMs = durationMs;
  }
  const range = { startMs: from.startMs, endMs };
  const length = range.endMs - range.startMs;
  if (length < limits.minMs) {
    return {
      ok: false,
      code: "SHORT",
      reason: `Sentences ${first} to ${last} run ${seconds(length)} s; a clip needs at least ${limits.minMs / 1000} s.`,
    };
  }
  if (length > limits.maxMs) {
    return {
      ok: false,
      code: "LONG",
      reason: `Sentences ${first} to ${last} run ${seconds(length)} s; a clip can be at most ${limits.maxMs / 1000} s.`,
    };
  }
  const clash = taken.find((other) => rangesOverlap(range, other));
  if (clash) {
    return {
      ok: false,
      code: "OVERLAP",
      reason: `Sentences ${first} to ${last} overlap another clip (${clash.startMs} to ${clash.endMs} ms); clips must not overlap.`,
    };
  }
  return { ok: true, range };
}

/** What the picker chose for one clip (ClipsPickOutput's clips, minus what code works out). */
export interface ResolvablePick {
  startSentence: number;
  endSentence: number;
  title: string;
  hook: string;
  score: number;
  reason: string;
}

export interface ResolvedClip extends ClipRange {
  rank: number;
  title: string;
  hook: string;
  score: number;
  reason: string;
}

/**
 * The picker's choices as clips: each checked by checkSentenceRange (those that fail, or overlap
 * a stronger pick, are dropped), at most limits.maxClips, ranked by score (the picker's own order
 * breaks ties), with the score kept in 0 to 10 and the text trimmed to its limits. `alreadyTaken`
 * are stretches in play from an earlier search (kept or dropped clips): nothing overlaps them.
 */
export function resolveClipPicks(
  picks: readonly ResolvablePick[],
  sentences: readonly TranscriptSentence[],
  limits: ClipPickLimits,
  durationMs: number | null,
  alreadyTaken: readonly ClipRange[] = [],
): ResolvedClip[] {
  const ordered = picks
    .map((pick, order) => ({ pick, order, score: clampScore(pick.score) }))
    .sort((a, b) => b.score - a.score || a.order - b.order);
  const taken: ClipRange[] = [...alreadyTaken];
  const accepted: Omit<ResolvedClip, "rank">[] = [];
  for (const { pick, score } of ordered) {
    if (accepted.length >= limits.maxClips) break;
    const check = checkSentenceRange(
      sentences,
      pick.startSentence,
      pick.endSentence,
      limits,
      durationMs,
      taken,
    );
    if (!check.ok) continue;
    taken.push(check.range);
    accepted.push({
      ...check.range,
      title: shorten(pick.title, CLIP_LIMITS.titleMaxChars),
      hook: shorten(pick.hook, CLIP_LIMITS.hookMaxChars),
      score,
      reason: shorten(pick.reason, CLIP_LIMITS.reasonMaxChars),
    });
  }
  return accepted.map((entry, i) => ({ rank: i + 1, ...entry }));
}

function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.round(Math.min(10, Math.max(0, score)) * 10) / 10;
}

function shorten(text: string, max: number): string {
  const letters = Array.from(text.replace(/\s+/g, " ").trim());
  return letters.length <= max ? letters.join("") : `${letters.slice(0, max - 1).join("")}…`;
}

/* ── Captions and editing ── */

/** One word to caption. */
export interface CaptionWord {
  startMs: number;
  endMs: number;
  text: string;
}

/**
 * C0 and C1 control characters (line feed, carriage return, NUL, NEL...) and the Unicode line and
 * paragraph separators. In a caption file any of them ends a line, so a word that carries one could
 * start a new line of the script.
 */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\0-\x1f\x7f-\x9f\u{2028}\u{2029}]+/gu;

/**
 * A transcript word as one line of plain text: every run of control characters and line breaks
 * becomes one space, and the ends are trimmed. Words come from a speech service outside this app.
 */
export function cleanCaptionText(text: string): string {
  return text.replace(CONTROL_CHARACTERS, " ").trim();
}

/** Every word of the transcript with a time: the provider's own, else a segment's split by length. */
function wordsOf(segments: readonly TranscriptSegment[]): CaptionWord[] {
  const words: CaptionWord[] = [];
  for (const segment of [...segments].sort((a, b) => a.startMs - b.startMs)) {
    const timed = segment.words.filter((word) => cleanCaptionText(word.text) !== "");
    if (timed.length > 0) {
      for (const word of timed) {
        words.push({
          startMs: word.startMs,
          endMs: Math.max(word.endMs, word.startMs),
          text: cleanCaptionText(word.text),
        });
      }
      continue;
    }
    const spoken = cleanCaptionText(segment.text).split(/\s+/).filter(Boolean);
    const weight = spoken.reduce((sum, text) => sum + Array.from(text).length + 1, 0);
    const span = Math.max(0, segment.endMs - segment.startMs);
    let at = segment.startMs;
    for (const text of spoken) {
      const share = ((Array.from(text).length + 1) / weight) * span;
      words.push({ startMs: Math.round(at), endMs: Math.round(at + share), text });
      at += share;
    }
  }
  return words;
}

/**
 * The words spoken between `startMs` and `endMs` of the source, timed from the start of the clip
 * (the render's own clock). A word belongs to the clip when its middle falls inside it. Words the
 * provider timed keep its timings; a segment without them is split by word length. Exactly the
 * transcript's words, in order: nothing is added, respelled or dropped.
 */
export function clipCaptionWords(
  segments: readonly TranscriptSegment[],
  startMs: number,
  endMs: number,
): CaptionWord[] {
  const length = endMs - startMs;
  return wordsOf(segments)
    .filter((word) => {
      const middle = (word.startMs + word.endMs) / 2;
      return middle >= startMs && middle < endMs;
    })
    .map((word) => ({
      startMs: Math.min(length, Math.max(0, word.startMs - startMs)),
      endMs: Math.min(length, Math.max(0, word.endMs - startMs)),
      text: word.text,
    }));
}

/**
 * `range` with a start or end that falls inside a word moved to that word's edge, so a trim never
 * cuts a word in half and the captions line up with the cut. Only the provider's own word timings
 * count; a start or end in a silence, or in a segment without them, is left as it is.
 */
export function snapToWords(segments: readonly TranscriptSegment[], range: ClipRange): ClipRange {
  const words = segments.flatMap((segment) => segment.words);
  const startIn = words.find((word) => word.startMs <= range.startMs && range.startMs < word.endMs);
  const endIn = words.find((word) => word.startMs < range.endMs && range.endMs <= word.endMs);
  return { startMs: startIn?.startMs ?? range.startMs, endMs: endIn?.endMs ?? range.endMs };
}

export type ClipEditCheck =
  | { ok: true; range: ClipRange }
  | { ok: false; code: Exclude<ClipRangeProblem, "BOUNDS">; reason: string };

/**
 * A person's new start and end for a clip: moved to the word edges of the transcript, then checked
 * against the edit limits, the length of the footage and every other live clip of the same upload.
 */
export function checkClipEdit(
  segments: readonly TranscriptSegment[],
  requested: ClipRange,
  durationMs: number | null,
  taken: readonly ClipRange[],
): ClipEditCheck {
  const snapped = snapToWords(segments, requested);
  if (snapped.endMs <= snapped.startMs) {
    return { ok: false, code: "ORDER", reason: "The clip has to end after it starts." };
  }
  if (durationMs !== null && snapped.endMs > durationMs + FOOTAGE_END_SLACK_MS) {
    return {
      ok: false,
      code: "FOOTAGE",
      reason: `The footage is ${seconds(durationMs)} s long; the clip can't run past it.`,
    };
  }
  // A word timed a little past the end of the file ends with the file.
  const range = {
    startMs: snapped.startMs,
    endMs: durationMs !== null ? Math.min(snapped.endMs, durationMs) : snapped.endMs,
  };
  const length = range.endMs - range.startMs;
  if (length < CLIP_LIMITS.editMinMs) {
    return {
      ok: false,
      code: "SHORT",
      reason: `A clip needs at least ${CLIP_LIMITS.editMinMs / 1000} seconds.`,
    };
  }
  if (length > CLIP_LIMITS.editMaxMs) {
    return {
      ok: false,
      code: "LONG",
      reason: `A clip can be at most ${CLIP_LIMITS.editMaxMs / 1000} seconds.`,
    };
  }
  if (taken.some((other) => rangesOverlap(range, other))) {
    return { ok: false, code: "OVERLAP", reason: "That overlaps another clip of this footage." };
  }
  return { ok: true, range };
}
