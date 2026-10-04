/*
 * Enmo's house rules against work that reads or looks machine-made, for every client: the first
 * client asked for "no direct AI-generated content or visuals" and no clichés or buzzwords, and it
 * is what every brand deserves. The agents' prompts quote these lists; the Higgsfield request adds
 * the image terms to every negative prompt, whatever the Visual Director wrote.
 */

/** What gives an image away as generated. Every render's negative prompt carries these. */
export const AI_LOOK_NEGATIVE_TERMS: readonly string[] = [
  "garbled text",
  "random letters",
  "extra fingers",
  "warped hands",
  "plastic skin",
  "waxy faces",
  "over-smoothed HDR",
  "glowing neon particles",
  "generic sci-fi holograms",
];

/** Stock phrases that read as machine-written: the Copywriter avoids them, QA sends them back. */
export const STOCK_PHRASES: readonly string[] = [
  "elevate",
  "unlock",
  "unleash",
  "game-changer",
  "revolutionize",
  "seamless",
  "cutting-edge",
  "next level",
  "supercharge",
  "delve",
  "harness the power",
  "in today's fast-paced world",
  "look no further",
  "embark on a journey",
  "take your brand to new heights",
  "synergy",
];
