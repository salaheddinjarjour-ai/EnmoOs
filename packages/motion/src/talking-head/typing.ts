/*
 * Pure helpers for the kinetic captions' typing (no React, no Remotion, so they unit-test plainly).
 */

const TATWEEL = String.fromCharCode(0x0640);
// Harakat, shadda and the other combining marks: U+0610-061A, U+064B-065F, U+0670, U+06D6-06ED,
// U+08D3-08FF.
const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF]/u;

/** Typing units: each letter together with any harakat or shadda that sit on it. */
export function units(text: string): string[] {
  const out: string[] = [];
  for (const ch of text) {
    if (MARKS.test(ch) && out.length > 0) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/** The word with `count` kashidas after its first `split` characters (unchanged when count is 0). */
export function withKashida(text: string, split: number, count: number): string {
  if (count <= 0 || split <= 0) return text;
  // A split between a letter and the marks on it would put the tatweel under the shadda or the
  // haraka: move it past them, so the kashida follows the whole typing unit.
  while (split < text.length && MARKS.test(text[split]!)) split += 1;
  if (split >= text.length) return text;
  return text.slice(0, split) + TATWEEL.repeat(count) + text.slice(split);
}
