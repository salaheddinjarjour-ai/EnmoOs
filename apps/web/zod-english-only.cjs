// @ts-check
/*
 * A Turbopack loader for the browser build (next.config.ts). zod re-exports every one of its
 * locales (error messages in some forty languages, ~255 KB minified) as the namespace `locales`,
 * from zod/v4/core/index.js and zod/v4/classic/external.js. `z` is a namespace too, and Turbopack
 * keeps every export of a namespace the code uses, so each page shipped all of them. The app reads
 * zod's messages in English only (zod's default), so `locales` keeps `en` alone. A file without the
 * re-export (another zod version) passes through as it is; src/app/zod-english-only.test.ts pins
 * the installed version.
 */
const REEXPORT = 'export * as locales from "../locales/index.js";';
const ENGLISH_ONLY = [
  'import zodEnglish from "../locales/en.js";',
  "export const locales = { en: zodEnglish };",
].join("\n");

/** @param {string} source */
module.exports = function zodEnglishOnly(source) {
  return source.replace(REEXPORT, ENGLISH_ONLY);
};
