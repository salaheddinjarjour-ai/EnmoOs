/*
 * Pure helpers for the kinetic captions' typing (no React, no Remotion, so they unit-test plainly).
 */

const TATWEEL = String.fromCharCode(0x0640);
const MARKS = /[ً-ٰٟۖ-ۭ]/u;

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
  if (count <= 0 || split <= 0 || split >= text.length) return text;
  return text.slice(0, split) + TATWEEL.repeat(count) + text.slice(split);
}
