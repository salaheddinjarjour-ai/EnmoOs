import {
  checkSentenceRange,
  compileBannedWords,
  scanForBannedWords,
  type ClipRange,
  type ClipsPickInput,
  type ClipsPickOutput,
  type Issue,
} from "@enmo/shared";

/*
 * VISUAL_DIRECTOR.clips business rules (Phase 2, unit G): the same checks the pick job applies in
 * code (checkSentenceRange), so a clip the job would drop is sent back for a correction instead:
 * both sentences exist and run in order, the stretch lies inside the recording and between the
 * length limits, no two clips overlap, there are no more than the limit, and the title, hook and
 * reason use no banned word.
 */

export function validateClipsPick(output: ClipsPickOutput, input: ClipsPickInput): Issue[] {
  const issues: Issue[] = [];
  const { limits, sentences, upload } = input;
  const taken: ClipRange[] = [];

  if (output.clips.length > limits.maxClips) {
    issues.push({
      path: "clips",
      message: `${output.clips.length} clips is more than the ${limits.maxClips} allowed; keep the strongest ${limits.maxClips}.`,
    });
  }

  output.clips.forEach((pick, index) => {
    const check = checkSentenceRange(
      sentences,
      pick.startSentence,
      pick.endSentence,
      limits,
      upload.durationMs,
      taken,
    );
    if (check.ok) taken.push(check.range);
    else issues.push({ path: `clips[${index}]`, message: check.reason });
  });

  if (input.client.bannedWords.length > 0) {
    const matcher = compileBannedWords(input.client.bannedWords);
    for (const hit of scanForBannedWords(output, matcher)) {
      issues.push({
        path: hit.path,
        message: `Uses the banned word "${hit.term}"${hit.match.toLowerCase() === hit.term.toLowerCase() ? "" : ` (as "${hit.match}")`}. Rewrite without it.`,
      });
    }
  }
  return issues;
}
