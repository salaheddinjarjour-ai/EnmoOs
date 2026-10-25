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

/**
 * Said at the end of every image prompt: words are set over the image later (the Adapter), and
 * lettering an image model draws comes out garbled, the surest sign of a generated picture.
 */
export const NO_LETTERING = "No text, letters, numbers or logos anywhere in the image.";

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
