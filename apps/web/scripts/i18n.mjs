/*
 * The app's texts, read from the source: which messages t(), tPlural(), rich() and richPlural() use,
 * and which texts a person would see that don't go through them.
 *
 *   node scripts/i18n.mjs missing [area]   messages with no Arabic yet, with where each is used
 *   node scripts/i18n.mjs leaks [area]     texts that skip the translation
 *
 * src/i18n/messages.test.ts fails on either. An area is a file of src/i18n/ar; a message used in two
 * areas belongs in `common`.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const WEB = path.join(import.meta.dirname, "..");
const SRC = path.join(WEB, "src");

/** Which dictionary file a source file's messages go in, by the first prefix that matches. */
const AREAS = [
  ["clients", ["components/clients/", "components/profile/", "components/onboarding/"]],
  [
    "chat",
    [
      "components/chat/",
      "components/campaign/",
      "components/brainstorm/",
      "components/logo/",
      "components/agent",
    ],
  ],
  [
    "calendar",
    [
      "components/calendar/",
      "components/results/",
      "components/media-plan/",
      "components/dashboard/",
      "components/command/",
      "components/kanban/",
      "components/home/",
    ],
  ],
  ["lab", ["components/lab/", "components/uploads/", "components/clips/", "components/approvals/"]],
  ["post", ["components/post/", "components/studio/", "components/vault/"]],
  [
    "team",
    [
      "components/team/",
      "components/developer/",
      "components/integrations/",
      "components/health/",
      "lib/capabilities",
      "lib/changelog",
    ],
  ],
  ["legal", ["components/legal/"]],
  ["shell", [""]],
];

export function areaOf(file) {
  return AREAS.find(([, prefixes]) => prefixes.some((prefix) => file.startsWith(prefix)))[0];
}

/** Not shown to anyone: tests, the translation itself, server routes, plumbing. */
const SKIP = [
  /^i18n\/(?!shared\.ts$)/,
  /\.test\.tsx?$/,
  /\.d\.ts$/,
  /^edge\//,
  /^app\/(v1|files)\//,
  /^app\/(layout|manifest)\.tsx?$/,
  /^app\/.*page\.tsx$/,
  /^lib\/use-compact/,
  /^components\/ui\/use-/,
];

export function sourceFiles() {
  const found = [];
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.tsx?$/.test(entry.name)) {
        const file = path.relative(SRC, full).split(path.sep).join("/");
        if (!SKIP.some((pattern) => pattern.test(file))) found.push(file);
      }
    }
  };
  walk(SRC);
  return found.sort();
}

const parse = (file) =>
  ts.createSourceFile(
    file,
    fs.readFileSync(path.join(SRC, file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

const isText = (node) => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
const lineOf = (source, node) =>
  source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

/** Every message: its English, its `one` form when it has one, and where it is used. */
export function collectMessages(files = sourceFiles()) {
  const messages = new Map();
  const problems = [];
  for (const file of files) {
    const source = parse(file);
    const add = (message, one, node) => {
      const entry = messages.get(message) ?? { message, one, places: [] };
      entry.places.push(`${file}:${lineOf(source, node)}`);
      messages.set(message, entry);
    };
    /** "a" or (x ? "a" : "b"): each text a call may be given. */
    const texts = (node) =>
      ts.isParenthesizedExpression(node)
        ? texts(node.expression)
        : ts.isConditionalExpression(node)
          ? [...texts(node.whenTrue), ...texts(node.whenFalse)]
          : isText(node)
            ? [node]
            : null;
    const visit = (node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const name = node.expression.text;
        if (name === "t" || name === "rich") {
          const found = node.arguments[0] && texts(node.arguments[0]);
          if (found) for (const text of found) add(text.text, undefined, text);
          else
            problems.push(
              `${file}:${lineOf(source, node)} ${name}() needs its text written out (use tMessage for a text that arrives)`,
            );
        }
        if (name === "tPlural" || name === "richPlural") {
          const forms = node.arguments[1];
          const form = (key) =>
            forms && ts.isObjectLiteralExpression(forms)
              ? forms.properties.find((property) => property.name?.getText(source) === key)
                  ?.initializer
              : undefined;
          const one = form("one");
          const other = form("other");
          if (one && other && isText(one) && isText(other)) add(other.text, one.text, other);
          else
            problems.push(
              `${file}:${lineOf(source, node)} ${name}() needs { one, other } written out`,
            );
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { messages: [...messages.values()], problems };
}

/* ── Texts that skip the translation ──────────────────────────────────────────────────────────── */

const ATTRIBUTES =
  /^(label|title|placeholder|description|hint|alt|aria-label|aria-description|aria-roledescription|aria-valuetext|heading|eyebrow|subtitle|note|confirmLabel|submitLabel|saveLabel|emptyText|text|caption|summary|body|what|whose|unit)$/;
const letters = (text) => /[A-Za-z]{2,}/.test(text);
const classes =
  /(^|\s)-?(flex|grid|text|bg|border|rounded|p[xytbse]?|m[xytbse]?|size|h|w|max|min|gap|items|justify|shadow|font|leading|tracking|z|top|start|end|bottom|inset|opacity|ring|outline|divide|translate|scale|animate|transition|duration|col|row|overflow|whitespace)-[\w[(/.%-]+(\s|$)|(^|\s)(relative|absolute|fixed|sticky|hidden|truncate|inline-flex)(\s|$)/;
const technical =
  /^(https?:|\/|#|\?|data:|[a-z]+\/[a-z0-9.+*-]+$|[A-Z_0-9]+$|[a-z][\w.-]*$)|[{}]\s*$|(calc|var|rgb|url|clamp|minmax)\(|\.(tsx?|png|jpe?g|svg|mp4|zip|json|pdf)$/;
/** Reads like words for a person: a sentence, or one capitalised word. */
const prose = (text) =>
  letters(text) &&
  /[a-z]/.test(text) &&
  !technical.test(text.trim()) &&
  !classes.test(text) &&
  (/[A-Za-z’']\s+\S/.test(text) || /^[A-Z“"(][a-z]+([ .,!?…:-]|$)/.test(text.trim()));

/** Names and codes that are the same in both languages. */
export const SAME = new Set([
  "English",
  "ENMO",
  "ENMO OS",
  "OS",
  "Higgsfield",
  "Remotion",
  "Inter",
  "Poppins",
  "Tajawal",
  "Space Grotesk",
  "Canva",
  "Telegram",
  "ElevenLabs",
  "LinkedIn",
  "SELF_ONLY",
  "Ctrl",
  "Enter",
  "Shift",
  "OAuth",
  "PNG",
  "JSON",
  "CSV",
  "HTTPS",
  "dryrun.enmo.marketing",
]);

export function collectLeaks(files = sourceFiles()) {
  const leaks = [];
  for (const file of files) {
    const source = parse(file);
    const report = (node, text) =>
      leaks.push({ file, line: lineOf(source, node), text: text.replace(/\s+/g, " ").trim() });
    const skipped = (text) => SAME.has(text.trim());
    const visit = (node) => {
      if (ts.isImportDeclaration(node) || ts.isTypeNode(node) || ts.isThrowStatement(node)) return;
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText(source).replace(/\s+/g, "");
        if (/^(t|rich|tPlural|richPlural)$/.test(callee)) {
          // Its own text is fine; what is handed to it as values still counts.
          node.arguments.slice(/lural$/.test(callee) ? 2 : 1).forEach(visit);
          return;
        }
        if (
          /(^|\.)(cx|buttonClasses|intlLocale|querySelector(All)?|getElementById|matchMedia|addEventListener|removeEventListener|createElement|closest|startsWith|endsWith|includes|indexOf|split|replace|replaceAll|match|test|getItem|setItem|definePreference|setAttribute|toggleAttribute|console\.\w+)$/.test(
            callee,
          )
        )
          return;
      }
      if (ts.isNewExpression(node) && !/ApiError/.test(node.expression.getText(source))) return;
      if (ts.isJsxText(node) && letters(node.text) && !skipped(node.text)) report(node, node.text);
      if (ts.isJsxAttribute(node)) {
        const name = node.name.getText(source);
        if (node.initializer && ts.isStringLiteral(node.initializer)) {
          if (
            ATTRIBUTES.test(name) &&
            letters(node.initializer.text) &&
            !skipped(node.initializer.text) &&
            !technical.test(node.initializer.text)
          )
            report(node, `${name}="${node.initializer.text}"`);
          return;
        }
        if (
          /^(className|.*ClassName|style|d|viewBox|id|href|key|type|name|src|variant|tone|size)$/.test(
            name,
          )
        )
          return;
      }
      if (isText(node) && !ts.isJsxAttribute(node.parent)) {
        const parent = node.parent;
        const compared =
          ts.isBinaryExpression(parent) && /^(===|!==)$/.test(parent.operatorToken.getText(source));
        const key =
          (ts.isPropertyAssignment(parent) && parent.name === node) ||
          ts.isCaseClause(parent) ||
          ts.isElementAccessExpression(parent) ||
          ts.isLiteralTypeNode(parent) ||
          ts.isExpressionStatement(parent);
        if (!compared && !key && prose(node.text) && !skipped(node.text)) report(node, node.text);
      }
      if (ts.isTemplateExpression(node)) {
        const fixed = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(
          " ",
        );
        const whole = [
          node.head.text,
          ...node.templateSpans.map((span) => `X${span.literal.text}`),
        ].join("");
        if (
          letters(fixed) &&
          /\s/.test(whole.trim()) &&
          !classes.test(whole) &&
          !classes.test(fixed) &&
          !technical.test(whole) &&
          !/^\s*[a-z-]+\(|px|%\)|rem\b/.test(whole)
        )
          report(node, node.getText(source));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return leaks;
}

/** `{name}` and `<name>` in a message, sorted: both languages must use the same ones. */
export function placeholders(text) {
  return [...new Set([...text.matchAll(/\{(\w+)\}|<(\w+)>/g)].map((match) => match[0]))].sort();
}

export function areasOf(entry) {
  const areas = new Set(entry.places.map((place) => areaOf(place.replace(/:\d+$/, ""))));
  return areas.size > 1 ? "common" : [...areas][0];
}

/* ── The command ──────────────────────────────────────────────────────────────────────────────── */

async function dictionary() {
  const keys = new Set();
  for (const name of fs.readdirSync(path.join(SRC, "i18n/ar"))) {
    const source = ts.createSourceFile(
      name,
      fs.readFileSync(path.join(SRC, "i18n/ar", name), "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const visit = (node, depth) => {
      if (ts.isPropertyAssignment(node) && depth === 0) {
        const key = node.name;
        keys.add(
          ts.isStringLiteral(key) || ts.isNoSubstitutionTemplateLiteral(key)
            ? key.text
            : key.getText(source),
        );
        return;
      }
      ts.forEachChild(node, (child) => visit(child, depth));
    };
    visit(source, 0);
  }
  return keys;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, area] = process.argv.slice(2);
  if (command === "missing") {
    const translated = await dictionary();
    const { messages, problems } = collectMessages();
    const left = messages
      .filter((entry) => !translated.has(entry.message))
      .map((entry) => ({ ...entry, area: areasOf(entry) }))
      .filter((entry) => !area || entry.area === area);
    for (const entry of left)
      console.log(
        JSON.stringify({
          ...(area ? {} : { area: entry.area }),
          message: entry.message,
          ...(entry.one ? { one: entry.one } : {}),
          at: entry.places[0],
        }),
      );
    for (const problem of problems) console.error(problem);
    console.error(`${left.length} messages without Arabic${area ? ` in ${area}` : ""}`);
  } else if (command === "leaks") {
    const leaks = collectLeaks().filter((leak) => !area || areaOf(leak.file) === area);
    for (const leak of leaks) console.log(`${leak.file}:${leak.line}\t${leak.text}`);
    console.error(`${leaks.length} texts skip the translation${area ? ` in ${area}` : ""}`);
  } else {
    console.error("node scripts/i18n.mjs missing|leaks [area]");
    process.exitCode = 1;
  }
}
