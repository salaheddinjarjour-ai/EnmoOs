import {
  PROFILE_LIMITS,
  type BrandFont,
  type BrandKitColor,
  type BrandKitColorRole,
  type BrandKitExtraction,
  type BrandKitFont,
  type BrandKitImage,
  type BrandKitLogo,
} from "@enmo/shared";

/*
 * What a client's website says about its brand, read by code (Phase 2, unit D). Pure and
 * deterministic: the same HTML and CSS always give the same BrandKitExtraction, so the model that
 * later writes the profile is always working from the same facts. A small tolerant HTML scanner
 * (no dependency) finds the page's title, meta tags, headings, paragraphs, logo candidates and
 * style sheet links; a CSS pass counts the colours and fonts the page really uses. Every scan is
 * one pass over the input with no backtracking, because the input is a stranger's page.
 */

export const MAX_STYLESHEETS = 3;
const MAX_ATTRS_PER_TAG = 60;
const MAX_INLINE_STYLES = 200;
const MAX_CAPTURE_CHARS = 2000;
const MIN_PARAGRAPH_CHARS = 40;
const MAX_URL_CHARS = 2048;
const MAX_FAMILY_CHARS = 80;
/** A colour whose channels differ by less than this reads as a grey. */
const NEUTRAL_SPREAD = 30;

/* ─── Text ──────────────────────────────────────────────────────────────────────────────────── */

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  copy: "©",
  reg: "®",
  trade: "™",
  middot: "·",
  bull: "•",
};

function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,10});/gi, (whole, body: string) => {
    if (body.startsWith("#")) {
      const code =
        body[1] === "x" || body[1] === "X"
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : "";
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** Control characters, soft hyphens, zero-width and direction-changing marks, the BOM. */
const INVISIBLE_CHARS = new RegExp(
  // eslint-disable-next-line no-control-regex
  "[\\u0000-\\u001f\\u007f-\\u009f\\u00ad\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u2069\\ufeff]",
  "g",
);

/**
 * One line of readable text: entities decoded, control characters and invisible direction marks
 * removed (they hide text from the people reviewing it), whitespace collapsed.
 */
export function cleanText(text: string): string {
  return decodeEntities(text).replace(INVISIBLE_CHARS, " ").replace(/\s+/g, " ").trim();
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function resolveHttps(href: string | undefined, base: string): string | null {
  if (!href) return null;
  try {
    const url = new URL(href.trim(), base);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const out = url.toString();
    return out.length <= MAX_URL_CHARS ? out : null;
  } catch {
    return null;
  }
}

/* ─── HTML scanner ──────────────────────────────────────────────────────────────────────────── */

type Token =
  | { kind: "open"; name: string; attrs: Record<string, string> }
  | { kind: "close"; name: string }
  | { kind: "text"; text: string }
  | { kind: "raw"; name: string; text: string };

/** Elements whose content is not markup. */
const RAW_TEXT = new Set(["script", "style", "title", "textarea"]);

const isSpace = (c: string | undefined): boolean =>
  c === " " || c === "\n" || c === "\t" || c === "\r" || c === "\f";
const isNameChar = (c: string | undefined): boolean => c !== undefined && /[A-Za-z0-9:_-]/.test(c);

function* tokenize(html: string): Generator<Token> {
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      yield { kind: "text", text: html.slice(i) };
      return;
    }
    if (lt > i) yield { kind: "text", text: html.slice(i, lt) };

    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      if (end === -1) return;
      i = end + 3;
      continue;
    }
    const next = html[lt + 1];
    if (next === "!" || next === "?") {
      const end = html.indexOf(">", lt + 2);
      if (end === -1) return;
      i = end + 1;
      continue;
    }
    if (next === "/") {
      let p = lt + 2;
      while (isNameChar(html[p])) p++;
      const name = html.slice(lt + 2, p).toLowerCase();
      if (!name) {
        // No name, so this is text: and no search for a ">", which on a page of "</ </ </ ..."
        // would run to the end of the page once per occurrence.
        yield { kind: "text", text: "<" };
        i = lt + 1;
        continue;
      }
      yield { kind: "close", name };
      // A named closing tag ends the scan if it has no ">": the rest is one tag.
      const end = html.indexOf(">", p);
      if (end === -1) return;
      i = end + 1;
      continue;
    }
    if (next === undefined || !/[A-Za-z]/.test(next)) {
      yield { kind: "text", text: "<" };
      i = lt + 1;
      continue;
    }

    // An opening tag: its name, then attributes up to ">".
    let p = lt + 1;
    while (isNameChar(html[p])) p++;
    const name = html.slice(lt + 1, p).toLowerCase();
    const attrs: Record<string, string> = {};
    let count = 0;
    let selfClosing = false;
    for (;;) {
      while (p < n && (isSpace(html[p]) || html[p] === "/")) {
        if (html[p] === "/") selfClosing = html[p + 1] === ">";
        p++;
      }
      if (p >= n) break;
      if (html[p] === ">") {
        p++;
        break;
      }
      const start = p;
      while (p < n && !isSpace(html[p]) && html[p] !== "=" && html[p] !== ">" && html[p] !== "/")
        p++;
      const attr = html.slice(start, p).toLowerCase();
      if (p === start) {
        p++;
        continue;
      }
      while (p < n && isSpace(html[p])) p++;
      let value = "";
      if (html[p] === "=") {
        p++;
        while (p < n && isSpace(html[p])) p++;
        const quote = html[p];
        if (quote === '"' || quote === "'") {
          const close = html.indexOf(quote, p + 1);
          value = html.slice(p + 1, close === -1 ? n : close);
          p = close === -1 ? n : close + 1;
        } else {
          const from = p;
          while (p < n && !isSpace(html[p]) && html[p] !== ">") p++;
          value = html.slice(from, p);
        }
      }
      if (count < MAX_ATTRS_PER_TAG && !(attr in attrs)) {
        attrs[attr] = decodeEntities(value);
        count++;
      }
    }
    yield { kind: "open", name, attrs };
    i = p;

    if (RAW_TEXT.has(name) && !selfClosing) {
      const closer = new RegExp(`</${name}[\\s>/]`, "gi");
      closer.lastIndex = i;
      const found = closer.exec(html);
      const stop = found ? found.index : n;
      yield { kind: "raw", name, text: html.slice(i, stop) };
      yield { kind: "close", name };
      if (!found) return;
      const end = html.indexOf(">", stop);
      if (end === -1) return;
      i = end + 1;
    }
  }
}

/* ─── The page ──────────────────────────────────────────────────────────────────────────────── */

export interface PageRead {
  pageUrl: string;
  title: string | null;
  siteName: string | null;
  description: string | null;
  language: string | null;
  /** Style sheets to fetch, in page order. */
  stylesheetUrls: string[];
  /** The page's own CSS: <style> blocks and style="" attributes (as rules). */
  css: string[];
  themeColor: string | null;
  /** Font families named by Google Fonts links. */
  linkedFonts: string[];
  logos: BrandKitLogo[];
  images: BrandKitImage[];
  headings: string[];
  paragraphs: string[];
}

/** Block-level tags: a heading or paragraph that is still open ends at the next of them. */
const BLOCK_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "body",
  "dd",
  "details",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "ul",
]);
const CAPTURED = new Set(["h1", "h2", "h3", "p"]);

function hasLogoMark(attrs: Record<string, string>): boolean {
  return ["src", "alt", "class", "id", "data-src"].some((name) =>
    (attrs[name] ?? "").toLowerCase().includes("logo"),
  );
}

/** The first `logo` an ld+json block names (a string, or an object with a url). */
function jsonLdLogo(raw: string): string | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const queue: { node: unknown; depth: number }[] = [{ node: data, depth: 0 }];
  let visited = 0;
  while (queue.length > 0 && visited++ < 200) {
    const { node, depth } = queue.shift() as { node: unknown; depth: number };
    if (Array.isArray(node)) {
      if (depth < 6) for (const item of node) queue.push({ node: item, depth: depth + 1 });
      continue;
    }
    if (node === null || typeof node !== "object") continue;
    for (const [key, value] of Object.entries(node)) {
      if (key === "logo") {
        const candidates = Array.isArray(value) ? value : [value];
        for (const candidate of candidates) {
          if (typeof candidate === "string") return candidate;
          if (candidate && typeof candidate === "object") {
            const object = candidate as Record<string, unknown>;
            const url = object.url ?? object.contentUrl;
            if (typeof url === "string") return url;
          }
        }
      } else if (depth < 6) {
        queue.push({ node: value, depth: depth + 1 });
      }
    }
  }
  return null;
}

function googleFontFamilies(href: string): string[] {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return [];
  }
  if (url.hostname !== "fonts.googleapis.com") return [];
  return url.searchParams
    .getAll("family")
    .flatMap((value) => value.split("|"))
    .map((value) => cleanText(value.split(":")[0] ?? "").replace(/\+/g, " "))
    .filter((family) => family.length > 0 && family.length <= MAX_FAMILY_CHARS);
}

export function readPage(html: string, pageUrl: string): PageRead {
  const page: PageRead = {
    pageUrl,
    title: null,
    siteName: null,
    description: null,
    language: null,
    stylesheetUrls: [],
    css: [],
    themeColor: null,
    linkedFonts: [],
    logos: [],
    images: [],
    headings: [],
    paragraphs: [],
  };
  const structured: BrandKitLogo[] = [];
  const pageLogos: BrandKitLogo[] = [];
  const touchIcons: BrandKitLogo[] = [];
  const icons: BrandKitLogo[] = [];
  const socialImages: BrandKitLogo[] = [];
  let ogDescription: string | null = null;
  let capture: { tag: string; parts: string[]; length: number } | null = null;
  let jsonLdOpen = false;

  const finishCapture = () => {
    if (!capture) return;
    const text = cleanText(capture.parts.join(""));
    if (capture.tag === "p") {
      if (text.length >= MIN_PARAGRAPH_CHARS) {
        page.paragraphs.push(clip(text, PROFILE_LIMITS.paragraphChars));
      }
    } else if (text) {
      page.headings.push(clip(text, PROFILE_LIMITS.headingChars));
    }
    capture = null;
  };

  for (const token of tokenize(html)) {
    if (token.kind === "text") {
      if (capture && capture.length < MAX_CAPTURE_CHARS) {
        capture.parts.push(token.text);
        capture.length += token.text.length;
      }
      continue;
    }
    if (token.kind === "close") {
      if (capture && (capture.tag === token.name || BLOCK_TAGS.has(token.name))) finishCapture();
      continue;
    }
    if (token.kind === "raw") {
      if (token.name === "title" && page.title === null) {
        page.title = cleanText(token.text) || null;
      } else if (token.name === "style") {
        page.css.push(token.text);
      } else if (token.name === "script" && jsonLdOpen) {
        // The site names its own logo in structured data.
        const url = resolveHttps(jsonLdLogo(token.text) ?? undefined, pageUrl);
        if (url) structured.push({ url, kind: "page-logo", alt: null });
      }
      jsonLdOpen = false;
      continue;
    }

    const { name, attrs } = token;
    if (capture && (BLOCK_TAGS.has(name) || name === "script")) finishCapture();
    if (CAPTURED.has(name)) capture = { tag: name, parts: [], length: 0 };
    else if (name === "br" && capture) capture.parts.push(" ");
    if (name === "script") jsonLdOpen = (attrs.type ?? "").toLowerCase().includes("ld+json");

    const style = attrs.style;
    if (style && page.css.length < MAX_INLINE_STYLES) page.css.push(`x{${style}}`);

    switch (name) {
      case "html":
        page.language = cleanText(attrs.lang ?? "") || null;
        break;
      case "meta": {
        const key = (attrs.name ?? attrs.property ?? "").toLowerCase();
        const content = cleanText(attrs.content ?? "");
        if (!content) break;
        if (key === "description" && page.description === null) page.description = content;
        else if (key === "og:description") ogDescription ??= content;
        else if (key === "og:site_name" && page.siteName === null) page.siteName = content;
        else if (key === "application-name") page.siteName ??= content;
        else if (key === "theme-color") page.themeColor ??= content;
        else if (key === "og:image" || key === "twitter:image") {
          const url = resolveHttps(content, pageUrl);
          if (url) socialImages.push({ url, kind: "social-image", alt: null });
        }
        break;
      }
      case "link": {
        const rels = (attrs.rel ?? "").toLowerCase().split(/\s+/);
        const href = attrs.href;
        if (!href) break;
        if (rels.includes("stylesheet")) {
          const url = resolveHttps(href, pageUrl);
          const families = googleFontFamilies(href);
          // Google's own font sheet is a list of @font-face rules; its families are counted from the link.
          if (
            url &&
            families.length === 0 &&
            page.stylesheetUrls.length < MAX_STYLESHEETS &&
            !page.stylesheetUrls.includes(url)
          ) {
            page.stylesheetUrls.push(url);
          }
          page.linkedFonts.push(...families);
        } else if (
          rels.includes("apple-touch-icon") ||
          rels.includes("apple-touch-icon-precomposed")
        ) {
          const url = resolveHttps(href, pageUrl);
          if (url) touchIcons.push({ url, kind: "apple-touch-icon", alt: null });
        } else if (rels.includes("icon")) {
          const url = resolveHttps(href, pageUrl);
          if (url) icons.push({ url, kind: "icon", alt: null });
        }
        break;
      }
      case "img": {
        const url = resolveHttps(attrs.src ?? attrs["data-src"], pageUrl);
        if (!url) break;
        const alt = cleanText(attrs.alt ?? "");
        if (hasLogoMark(attrs)) {
          pageLogos.push({ url, kind: "page-logo", alt: alt || null });
        } else if (alt) {
          const tiny = [attrs.width, attrs.height].some((v) => v !== undefined && Number(v) <= 2);
          if (!tiny) page.images.push({ url, alt: clip(alt, 200) });
        }
        break;
      }
      default:
        break;
    }
  }
  finishCapture();

  page.description ??= ogDescription;
  page.title = page.title ? clip(page.title, 200) : null;
  page.description = page.description ? clip(page.description, 500) : null;
  page.siteName = page.siteName ? clip(page.siteName, 100) : null;

  const seen = new Set<string>();
  for (const logo of [...structured, ...pageLogos, ...touchIcons, ...icons, ...socialImages]) {
    if (seen.has(logo.url) || page.logos.length >= PROFILE_LIMITS.logos) continue;
    seen.add(logo.url);
    page.logos.push(logo);
  }
  const dedupe = <T>(items: T[], key: (item: T) => string, max: number): T[] => {
    const keys = new Set<string>();
    return items.filter((item) => !keys.has(key(item)) && keys.add(key(item))).slice(0, max);
  };
  page.images = dedupe(
    page.images.filter((image) => !seen.has(image.url)),
    (image) => image.url,
    PROFILE_LIMITS.images,
  );
  page.headings = dedupe(page.headings, (heading) => heading, PROFILE_LIMITS.headings);
  page.paragraphs = dedupe(page.paragraphs, (paragraph) => paragraph, PROFILE_LIMITS.paragraphs);
  return page;
}

/* ─── CSS ───────────────────────────────────────────────────────────────────────────────────── */

/** Removes comments and url(...) bodies (data URLs hold semicolons and colours that aren't ours). */
function stripCssNoise(css: string): string {
  let out = "";
  let i = 0;
  while (i < css.length) {
    const comment = css.indexOf("/*", i);
    if (comment === -1) {
      out += css.slice(i);
      break;
    }
    out += css.slice(i, comment);
    const end = css.indexOf("*/", comment + 2);
    if (end === -1) break;
    out += " ";
    i = end + 2;
  }
  let clean = "";
  let j = 0;
  const urlStart = /url\(/gi;
  for (;;) {
    urlStart.lastIndex = j;
    const found = urlStart.exec(out);
    if (!found) {
      clean += out.slice(j);
      break;
    }
    clean += `${out.slice(j, found.index)}url()`;
    const close = out.indexOf(")", found.index + 4);
    if (close === -1) break;
    j = close + 1;
  }
  return clean;
}

function toHex(r: number, g: number, b: number): string {
  const channel = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase();
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = (((h % 360) + 360) % 360) / 360;
  const sat = Math.max(0, Math.min(1, s));
  const light = Math.max(0, Math.min(1, l));
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  const channel = (t: number) => {
    const x = (t + 1) % 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return toHex(channel(hue + 1 / 3) * 255, channel(hue) * 255, channel(hue - 1 / 3) * 255);
}

function number(text: string | undefined, scale = 1): number {
  if (text === undefined) return NaN;
  return text.endsWith("%") ? (parseFloat(text) / 100) * scale : parseFloat(text);
}

/** Every colour literal in a CSS value, as #RRGGBB, in order. Fully transparent ones are skipped. */
export function colorsIn(value: string): string[] {
  const found: { index: number; hex: string }[] = [];
  for (const m of value.matchAll(
    /#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![0-9a-z_-])/gi,
  )) {
    const digits = (m[1] ?? "").toLowerCase();
    const long = digits.length <= 4 ? [...digits].map((c) => c + c).join("") : digits;
    if (long.length === 8 && long.slice(6) === "00") continue;
    found.push({ index: m.index ?? 0, hex: `#${long.slice(0, 6)}`.toUpperCase() });
  }
  for (const m of value.matchAll(/rgba?\(\s*([^)]{1,80})\)/gi)) {
    const parts = (m[1] ?? "").trim().split(/[\s,/]+/);
    const [r, g, b] = [number(parts[0], 255), number(parts[1], 255), number(parts[2], 255)];
    const alpha = parts[3] === undefined ? 1 : number(parts[3], 1);
    if ([r, g, b].some(Number.isNaN) || alpha === 0) continue;
    found.push({ index: m.index ?? 0, hex: toHex(r, g, b) });
  }
  for (const m of value.matchAll(/hsla?\(\s*([^)]{1,80})\)/gi)) {
    const parts = (m[1] ?? "").trim().split(/[\s,/]+/);
    const h = parseFloat(parts[0] ?? "");
    const [s, l] = [number(parts[1], 1), number(parts[2], 1)];
    const alpha = parts[3] === undefined ? 1 : number(parts[3], 1);
    if ([h, s, l].some(Number.isNaN) || alpha === 0) continue;
    found.push({ index: m.index ?? 0, hex: hslToHex(h, s, l) });
  }
  return found.sort((a, b) => a.index - b.index).map((c) => c.hex);
}

const COLOR_PROPERTY =
  /^(color|background|background-color|background-image|border|border-(top|right|bottom|left)(-color)?|border-color|fill|stroke|outline|outline-color|accent-color|caret-color|text-decoration-color)$/;

/** The palette slot a custom property's name asks for: `--brand-primary`, `--color-bg`. */
export function roleOfName(name: string): BrandKitColorRole | null {
  const tokens = name
    .toLowerCase()
    .replace(/^-+/, "")
    .split(/[^a-z0-9]+/);
  const has = (...words: string[]) => words.some((word) => tokens.includes(word));
  if (has("bg", "background", "surface")) return "background";
  if (has("text", "foreground", "fg")) return "text";
  if (has("accent")) return "accent";
  if (has("secondary")) return "secondary";
  if (has("primary", "brand", "main")) return "primary";
  return null;
}

const GENERIC_FAMILIES = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "emoji",
  "math",
  "fangsong",
  "inherit",
  "initial",
  "unset",
  "revert",
  "revert-layer",
  // The operating system's own UI and emoji fonts, as system font stacks list them.
  "-apple-system",
  "blinkmacsystemfont",
  "segoe ui",
  "sfmono-regular",
  "apple color emoji",
  "segoe ui emoji",
  "segoe ui symbol",
  "noto color emoji",
]);

/** Values a font property takes that aren't a family: weights, styles, `font-display` and the like. */
const FONT_KEYWORDS = new Set([
  "normal",
  "bold",
  "bolder",
  "lighter",
  "italic",
  "oblique",
  "small-caps",
  "none",
  "auto",
  "swap",
  "block",
  "fallback",
  "optional",
]);

/** Words in a custom property's name that make it a font's weight, size or the like, not its family. */
const NOT_A_FAMILY = new Set([
  "weight",
  "size",
  "style",
  "stretch",
  "feature",
  "settings",
  "variation",
  "variant",
  "kerning",
  "synthesis",
  "smoothing",
  "optical",
  "leading",
  "tracking",
  "spacing",
  "height",
]);

/** A custom property that holds a font family (`--font-display`), not a weight (`--font-weight-bold`). */
function namesAFamily(property: string): boolean {
  if (!/font|family/.test(property)) return false;
  return !property.split(/[^a-z0-9]+/).some((word) => NOT_A_FAMILY.has(word));
}

const BRAND_FONT_BY_FAMILY: Readonly<Record<string, BrandFont>> = {
  "space grotesk": "SPACE_GROTESK",
  inter: "INTER",
  "inter var": "INTER",
  "inter variable": "INTER",
  "jetbrains mono": "JETBRAINS_MONO",
  poppins: "POPPINS",
  tajawal: "TAJAWAL",
};

export function brandFontOf(family: string): BrandFont | null {
  return BRAND_FONT_BY_FAMILY[family.toLowerCase()] ?? null;
}

/**
 * The first family in a `font-family` list that names a real font. A generic or system family
 * ends the search: what follows it is a fallback for it, not the site's choice. Weights, keywords,
 * variables and next/font's "… Fallback" faces are skipped.
 */
export function firstFamily(value: string): string | null {
  const list: Array<{ text: string; quoted: boolean }> = [];
  let current = { text: "", quoted: false };
  let quote: string | null = null;
  for (const char of value.replace(/!important/gi, "")) {
    if (quote) {
      if (char === quote) quote = null;
      else current.text += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      current.quoted = true;
    } else if (char === ",") {
      list.push(current);
      current = { text: "", quoted: false };
    } else current.text += char;
  }
  list.push(current);
  for (const entry of list) {
    const family = cleanText(entry.text);
    if (!family || family.length > MAX_FAMILY_CHARS || /[(){}<>;]/.test(family)) continue;
    const key = family.toLowerCase();
    if (GENERIC_FAMILIES.has(key)) return null;
    // An unquoted name never starts with a digit or "--" ("500", "1.125rem", a variable's name);
    // a quoted one is always a family, such as the Arabic "29LT Bukra".
    const notAName = !entry.quoted && /^(?:[\d.+]|--)/.test(family);
    if (notAName || FONT_KEYWORDS.has(key) || / fallback$/.test(key)) continue;
    return family;
  }
  return null;
}

interface ColorTally {
  uses: number;
  role: BrandKitColorRole | null;
  source: BrandKitColor["source"];
}

const SOURCE_RANK: Record<BrandKitColor["source"], number> = {
  "css-variable": 0,
  "theme-color": 1,
  stylesheet: 2,
};

function analyseCss(sheets: readonly string[], page: PageRead) {
  const colors = new Map<string, ColorTally>();
  const fonts = new Map<string, { family: string; uses: number }>();

  const addColor = (hex: string, source: ColorTally["source"], role: BrandKitColorRole | null) => {
    const tally = colors.get(hex) ?? { uses: 0, role: null, source: "stylesheet" as const };
    tally.uses += 1;
    tally.role ??= role;
    if (SOURCE_RANK[source] < SOURCE_RANK[tally.source]) tally.source = source;
    colors.set(hex, tally);
  };
  const addFont = (family: string) => {
    const key = family.toLowerCase();
    const entry = fonts.get(key) ?? { family, uses: 0 };
    entry.uses += 1;
    fonts.set(key, entry);
  };

  for (const css of [...page.css, ...sheets]) {
    for (const segment of stripCssNoise(css).split(/[{};]/)) {
      const colon = segment.indexOf(":");
      if (colon < 1) continue;
      const property = segment.slice(0, colon).trim().toLowerCase();
      if (!/^(--[a-z0-9_-]+|[a-z-]+)$/.test(property)) continue;
      const value = segment.slice(colon + 1).trim();
      if (!value) continue;

      if (property.startsWith("--")) {
        if (property.startsWith("--tw-") || property.includes("shadow")) continue;
        const literals = colorsIn(value);
        if (literals.length > 0) {
          const role = roleOfName(property);
          for (const hex of literals) addColor(hex, "css-variable", role);
        } else if (namesAFamily(property)) {
          const family = firstFamily(value);
          if (family) addFont(family);
        }
      } else if (COLOR_PROPERTY.test(property)) {
        for (const hex of colorsIn(value)) addColor(hex, "stylesheet", null);
      } else if (property === "font-family") {
        const family = firstFamily(value);
        if (family) addFont(family);
      }
    }
  }
  if (page.themeColor) {
    for (const hex of colorsIn(page.themeColor).slice(0, 1)) addColor(hex, "theme-color", null);
  }
  for (const family of page.linkedFonts) addFont(family);
  return { colors, fonts };
}

function spreadOf(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.max(r, g, b) - Math.min(r, g, b);
}

/** Roles first, then the page's theme colour, then saturated colours, then greys; most used first. */
function rankOf(hex: string, tally: ColorTally): number {
  if (tally.role) return 0;
  if (tally.source === "theme-color") return 1;
  return spreadOf(hex) < NEUTRAL_SPREAD ? 3 : 2;
}

/** The colours worth showing: at most PROFILE_LIMITS.colors, with room kept for a few greys. */
function pickColors(tallies: Map<string, ColorTally>): BrandKitColor[] {
  const ranked = [...tallies.entries()]
    .map(([hex, tally]) => ({ hex, tally, rank: rankOf(hex, tally) }))
    .sort((a, b) => a.rank - b.rank || b.tally.uses - a.tally.uses || a.hex.localeCompare(b.hex));
  const colourful = ranked.filter((entry) => entry.rank < 3).slice(0, PROFILE_LIMITS.colors - 4);
  const greys = ranked
    .filter((entry) => entry.rank === 3)
    .slice(0, PROFILE_LIMITS.colors - colourful.length);
  return [...colourful, ...greys].map(({ hex, tally }) => ({
    hex,
    uses: tally.uses,
    role: tally.role,
    source: tally.source,
  }));
}

/** The page and its style sheets boiled down to what the profile is written from. */
export function buildExtraction(page: PageRead, sheets: readonly string[]): BrandKitExtraction {
  const { colors, fonts } = analyseCss(sheets, page);
  const fontList: BrandKitFont[] = [...fonts.values()]
    .sort((a, b) => b.uses - a.uses || a.family.toLowerCase().localeCompare(b.family.toLowerCase()))
    .slice(0, PROFILE_LIMITS.fonts)
    .map(({ family, uses }) => ({ family, uses, brandFont: brandFontOf(family) }));
  return {
    pageUrl: page.pageUrl,
    title: page.title,
    siteName: page.siteName,
    description: page.description,
    language: page.language,
    colors: pickColors(colors),
    fonts: fontList,
    logos: page.logos,
    images: page.images,
    headings: page.headings,
    paragraphs: page.paragraphs,
    stylesheetsRead: sheets.length,
  };
}
