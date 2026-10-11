import {
  CLIP_LIMITS,
  checkSentenceRange,
  compileBannedWords,
  type ClipPick,
  type ClipRange,
  type ClipsPickInput,
  type ClipsPickOutput,
} from "@enmo/shared";
import { hashOf } from "./seed";
import { scrubBannedWords } from "./text";

/** The same recording, however often its clips are picked. */
export function clipsSubject(input: ClipsPickInput): unknown {
  return [input.client.name, input.upload.fileName, input.upload.durationMs];
}

function firstWords(text: string, count: number): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, count)
    .join(" ")
    .replace(/[,.:;!?…؟،]+$/u, "");
}

/**
 * Walks the sentences from the start and cuts a clip of a seeded length wherever one fits the
 * limits, skipping a sentence between clips. Each clip opens on the sentence it starts at, so the
 * title and hook are the speaker's own words. Deterministic: the same transcript gives the same
 * clips, and never one the validator would refuse.
 */
export function mockClipsPick(input: ClipsPickInput): ClipsPickOutput {
  const { sentences, limits, upload } = input;
  const taken: ClipRange[] = [];
  const picks: ClipPick[] = [];
  let at = 0;
  while (at < sentences.length && picks.length < Math.min(limits.maxClips, CLIP_LIMITS.maxClips)) {
    const seed = hashOf([upload.fileName, at]);
    const wanted = limits.minMs + 4_000 + (seed % Math.max(1, limits.maxMs - limits.minMs - 8_000));
    let last = at;
    while (
      last + 1 < sentences.length &&
      sentences[last]!.endMs - sentences[at]!.startMs < wanted &&
      sentences[last + 1]!.endMs - sentences[at]!.startMs <= limits.maxMs
    ) {
      last++;
    }
    const check = checkSentenceRange(sentences, at, last, limits, upload.durationMs, taken);
    if (!check.ok) {
      at++;
      continue;
    }
    taken.push(check.range);
    const opening = sentences[at]!.text;
    const seconds = Math.round((check.range.endMs - check.range.startMs) / 1000);
    picks.push({
      startSentence: at,
      endSentence: last,
      title: firstWords(opening, 6) || "A clip from the recording",
      hook: opening,
      score: 6 + (seed % 35) / 10,
      reason: `It opens on a clear statement and stays on one idea for ${seconds} seconds, so it stands without the rest of the recording.`,
    });
    at = last + 2;
  }
  picks.sort((a, b) => b.score - a.score);
  const matcher = compileBannedWords(input.client.bannedWords);
  return scrubBannedWords({ clips: picks }, matcher, []);
}

export function narrateClips(input: ClipsPickInput, output: object): string {
  const clips = (output as Partial<ClipsPickOutput>).clips ?? [];
  const minutes = Math.round(input.upload.durationMs / 60_000);
  return [
    `Reading ${input.sentences.length} sentences of ${input.upload.fileName}, about ${minutes <= 0 ? "under a minute" : `${minutes} minutes`}.`,
    clips.length === 0
      ? "Nothing in it stands on its own at the length a short needs."
      : `${clips.length} stretches open on a clear statement and stay on one idea, each between ${limits(input)}.`,
  ].join("\n");
}

function limits(input: ClipsPickInput): string {
  return `${input.limits.minMs / 1000} and ${input.limits.maxMs / 1000} seconds`;
}
