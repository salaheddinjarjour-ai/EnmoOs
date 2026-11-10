import {
  ONBOARDING_FIELD_LABEL,
  ONBOARDING_LIMITS,
  ONBOARDING_LIST_KEYS,
  ONBOARDING_QUESTIONS_CLOSING,
  ONBOARDING_TEXT_KEYS,
  PALETTE_SLOTS,
  type BrandFont,
  type DiscoveryAnswer,
  type ManagerOnboardOutput,
  type OnboardingApplied,
  type OnboardingFieldKey,
  type OnboardingFieldState,
  type OnboardingFields,
  type OnboardingListField,
  type OnboardingListKey,
  type OnboardingQuestionDto,
  type OnboardingSource,
  type OnboardingTextField,
  type OnboardingTextKey,
  type Platform,
  type VisualStyleTokens,
} from "@enmo/shared";

/*
 * The onboarding proposal's logic, kept apart from the database and the job (roadmap item 2):
 * which fields a person has set by hand (locks), the fields as the review shows them, the skill
 * file composed from the knowledge fields, the questions, and how answers fill the fields. Pure
 * and deterministic, so it is tested on its own.
 */

/** What the model reads of the client when it builds the fields. */
export interface ClientProfileNow {
  name: string;
  brandVoice: string;
  bannedWords: readonly string[];
  visualStyle: VisualStyleTokens;
  enabledPlatforms: readonly Platform[];
  logoUrl: string | null;
  /** The current skill file's text; null before the first version. */
  skillFile: string | null;
}

/** The last accepted proposal, which says what onboarding wrote and what the person changed. */
export interface LastAccepted {
  applied: OnboardingApplied;
  acceptedAt: Date;
  /** The accepting person's name, when known. */
  acceptedBy: string | null;
}

export type LockKey = OnboardingFieldKey | "skillFile" | "logo";

/** The keys the knowledge fields share a lock with: they only live in the skill file. */
const SKILL_ONLY: readonly OnboardingFieldKey[] = [
  "business",
  "products",
  "audience",
  "goals",
  "themes",
  "competitors",
];

const PALETTE_KEYS = [...PALETTE_SLOTS];
const TYPE_KEYS = ["display", "body"] as const;

/**
 * The client's value for `key`, in the shape `applied` stores it; undefined for a skill-only key
 * (it has no column of its own: it lives in the skill file).
 */
export function currentValueOf(client: ClientProfileNow, key: LockKey): unknown {
  switch (key) {
    case "voice":
      return client.brandVoice;
    case "bannedWords":
      return [...client.bannedWords];
    case "palette":
      return { ...client.visualStyle.palette };
    case "typography":
      return { ...client.visualStyle.typography };
    case "keywords":
      return [...client.visualStyle.keywords];
    case "imagery":
      return client.visualStyle.imagery;
    case "avoid":
      return [...client.visualStyle.avoid];
    case "platforms":
      return [...client.enabledPlatforms];
    case "skillFile":
      return client.skillFile;
    case "logo":
      return client.logoUrl;
    case "business":
    case "products":
    case "audience":
    case "goals":
    case "themes":
    case "competitors":
      return undefined;
  }
}

const fold = (text: string) => text.normalize("NFKC").trim().toLocaleLowerCase();

/**
 * Whether the client still holds what onboarding wrote: strings as written, lists as sets (the
 * API de-duplicates and the order carries no meaning), objects slot by slot for the slots that
 * were written (an accepted palette names only some slots).
 */
export function stillAsWritten(current: unknown, written: unknown): boolean {
  if (Array.isArray(written)) {
    if (!Array.isArray(current)) return false;
    const now = new Set(current.map((item) => fold(String(item))));
    return (
      written.length === current.length && written.every((item) => now.has(fold(String(item))))
    );
  }
  if (written && typeof written === "object") {
    if (!current || typeof current !== "object") return false;
    const now = current as Record<string, unknown>;
    return Object.entries(written as Record<string, unknown>).every(([slot, value]) =>
      stillAsWritten(now[slot], value),
    );
  }
  if (typeof written === "string" && typeof current === "string") {
    return written.trim() === current.trim();
  }
  return written === current;
}

function dateWords(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * The fields a person set by hand, with the reason: edited when accepting the last proposal, or
 * changed since in the client's own forms. Those are never written over. A field onboarding
 * never wrote is not locked, even when a person typed it before any run (it is proposed, and the
 * review pre-ticks nothing that has a value).
 */
export function lockedFields(
  client: ClientProfileNow,
  last: LastAccepted | null,
): Map<LockKey, string> {
  const locks = new Map<LockKey, string>();
  if (!last) return locks;
  const who = last.acceptedBy ?? "a teammate";
  const when = dateWords(last.acceptedAt);
  for (const [key, entry] of Object.entries(last.applied)) {
    const lockKey = key as LockKey;
    if (entry.edited) {
      locks.set(lockKey, `Set by ${who} on ${when}`);
      continue;
    }
    const current = currentValueOf(client, lockKey);
    if (current !== undefined && !stillAsWritten(current, entry.value)) {
      locks.set(lockKey, `Changed by hand since ${when}`);
    }
  }
  const skillLock = locks.get("skillFile");
  if (skillLock) for (const key of SKILL_ONLY) locks.set(key, skillLock);
  return locks;
}

/* ─── The fields as the review shows them ────────────────────────────────────────────────────── */

function stateOf(
  locked: boolean,
  proposedEmpty: boolean,
  currentEmpty: boolean,
): OnboardingFieldState {
  if (locked) return "kept";
  if (proposedEmpty) return "empty";
  return currentEmpty ? "new" : "update";
}

/** The words for a source, as the review shows them next to a field. */
export type SourceLabeler = (source: OnboardingSource) => string | null;

export interface LogoCandidate {
  uploadId: string;
  fileName: string;
}

export interface BuildFieldsInput {
  output: ManagerOnboardOutput;
  client: ClientProfileNow;
  locks: ReadonlyMap<LockKey, string>;
  /** The newest picture on the shelf whose name says it is the logo, if any. */
  logo: LogoCandidate | null;
  labelOf: SourceLabeler;
  questions: readonly OnboardingQuestionDto[];
}

/** The proposal per field, with its state against the client as it is now. */
export function buildFields(input: BuildFieldsInput): OnboardingFields {
  const { output, client, locks, labelOf } = input;
  const sourceOf = (locked: boolean, filled: boolean, source: OnboardingSource) =>
    locked || !filled || source.kind === "none" ? null : source;
  const base = (key: LockKey, filled: boolean, source: OnboardingSource) => {
    const locked = locks.has(key);
    const kept = sourceOf(locked, filled, source);
    return {
      source: kept,
      sourceLabel: kept ? labelOf(kept) : null,
      keptReason: locks.get(key) ?? null,
      locked,
    };
  };

  const texts: OnboardingTextField[] = ONBOARDING_TEXT_KEYS.map((key) => {
    const entry = output[key];
    const current = (currentValueOf(client, key) as string | null) ?? "";
    const filled = entry.value.trim() !== "";
    const { locked, ...rest } = base(key, filled, entry.source);
    return {
      key,
      ...rest,
      proposed: locked ? "" : entry.value.trim(),
      current,
      state: stateOf(locked, !filled, current.trim() === ""),
    };
  });

  const lists: OnboardingListField[] = ONBOARDING_LIST_KEYS.map((key) => {
    const entry = output[key];
    const current = (currentValueOf(client, key) as string[] | null) ?? [];
    const filled = entry.items.length > 0;
    const { locked, ...rest } = base(key, filled, entry.source);
    return {
      key,
      ...rest,
      proposed: locked ? [] : entry.items.map((item) => item.trim()).filter(Boolean),
      current,
      state: stateOf(locked, !filled, current.length === 0),
    };
  });

  const paletteProposed: Partial<Record<(typeof PALETTE_SLOTS)[number], string>> = {};
  for (const slot of PALETTE_KEYS) {
    const hex = output.palette[slot];
    if (hex) paletteProposed[slot] = hex.toUpperCase();
  }
  const paletteFilled = Object.keys(paletteProposed).length > 0;
  const paletteBase = base("palette", paletteFilled, output.palette.source);
  const palette = {
    key: "palette" as const,
    source: paletteBase.source,
    sourceLabel: paletteBase.sourceLabel,
    keptReason: paletteBase.keptReason,
    proposed: paletteBase.locked ? {} : paletteProposed,
    current: { ...client.visualStyle.palette },
    // The palette always has a value (the neutral defaults), so a proposal is an update.
    state: stateOf(paletteBase.locked, !paletteFilled, false),
  };

  const typographyProposed: Partial<Record<(typeof TYPE_KEYS)[number], BrandFont>> = {};
  for (const slot of TYPE_KEYS) {
    const font = output.typography[slot];
    if (font !== "NONE") typographyProposed[slot] = font;
  }
  const typographyFilled = Object.keys(typographyProposed).length > 0;
  const typographyBase = base("typography", typographyFilled, output.typography.source);
  const typography = {
    key: "typography" as const,
    source: typographyBase.source,
    sourceLabel: typographyBase.sourceLabel,
    keptReason: typographyBase.keptReason,
    proposed: typographyBase.locked ? {} : typographyProposed,
    current: { ...client.visualStyle.typography },
    state: stateOf(typographyBase.locked, !typographyFilled, false),
  };

  const platformsFilled = output.platforms.items.length > 0;
  const platformsBase = base("platforms", platformsFilled, output.platforms.source);
  const platforms = {
    key: "platforms" as const,
    source: platformsBase.source,
    sourceLabel: platformsBase.sourceLabel,
    keptReason: platformsBase.keptReason,
    proposed: platformsBase.locked ? [] : [...new Set(output.platforms.items)],
    current: [...client.enabledPlatforms],
    state: stateOf(platformsBase.locked, !platformsFilled, false),
  };

  const skillLocked = locks.has("skillFile");
  const fields: OnboardingFields = {
    texts,
    lists,
    palette,
    typography,
    platforms,
    skillFile: {
      proposed: "",
      current: client.skillFile,
      state: skillLocked ? "kept" : client.skillFile?.trim() ? "update" : "new",
      keptReason: locks.get("skillFile") ?? null,
    },
    logo: {
      uploadId: locks.has("logo") ? null : (input.logo?.uploadId ?? null),
      fileName: locks.has("logo") ? null : (input.logo?.fileName ?? null),
      current: client.logoUrl,
      state: stateOf(locks.has("logo"), input.logo === null, client.logoUrl === null),
      keptReason: locks.get("logo") ?? null,
    },
  };
  fields.skillFile.proposed = skillLocked
    ? ""
    : composeSkillFile(client.name, fields, input.questions);
  return fields;
}

/* ─── The skill file ─────────────────────────────────────────────────────────────────────────── */

function withSource(text: string, label: string | null): string {
  return label ? `${text} (from ${label})` : text;
}

function textOf(fields: OnboardingFields, key: OnboardingTextKey): OnboardingTextField | undefined {
  return fields.texts.find((field) => field.key === key);
}

function listOf(fields: OnboardingFields, key: OnboardingListKey): OnboardingListField | undefined {
  return fields.lists.find((field) => field.key === key);
}

/**
 * Markdown for the whole team and every agent, built from the fields with a source note on each
 * line and the open questions at the end. Only sections with something to say are written.
 */
export function composeSkillFile(
  name: string,
  fields: OnboardingFields,
  questions: readonly OnboardingQuestionDto[],
): string {
  const lines: string[] = [`# ${name}`, ""];
  const section = (title: string, body: string[]) => {
    if (body.length === 0) return;
    lines.push(`## ${title}`, ...body, "");
  };
  const text = (key: OnboardingTextKey): string[] => {
    const field = textOf(fields, key);
    return field && field.proposed ? [withSource(field.proposed, field.sourceLabel)] : [];
  };
  const list = (key: OnboardingListKey, prefix = ""): string[] => {
    const field = listOf(fields, key);
    if (!field || field.proposed.length === 0) return [];
    return [withSource(`${prefix}${field.proposed.join(", ")}`, field.sourceLabel)];
  };

  section("What the business does", [
    ...text("business"),
    ...list("products", "Products and services: "),
  ]);
  section("Who it serves", text("audience"));
  section("Goals", list("goals"));
  section("How it sounds", text("voice"));
  section("Words and claims", list("bannedWords", "Never say: "));
  const palette = fields.palette;
  const paletteLine = Object.entries(palette.proposed)
    .map(([slot, hex]) => `${slot} ${hex}`)
    .join(", ");
  const typography = fields.typography;
  const typographyLine = Object.entries(typography.proposed)
    .map(([slot, font]) => `${slot} ${font}`)
    .join(", ");
  section("Visual identity", [
    ...(paletteLine ? [withSource(`Colours: ${paletteLine}`, palette.sourceLabel)] : []),
    ...(typographyLine ? [withSource(`Fonts: ${typographyLine}`, typography.sourceLabel)] : []),
    ...list("keywords", "Style keywords: "),
    ...text("imagery"),
    ...list("avoid", "Never show: "),
  ]);
  section("Content themes", list("themes"));
  section("Competitors", list("competitors"));
  const platforms = fields.platforms;
  if (platforms.proposed.length > 0) {
    section("Platforms", [withSource(platforms.proposed.join(", "), platforms.sourceLabel)]);
  }
  const open = questions.filter((question) => question.answer === null);
  section(
    "Open questions",
    open.map((question) => `- ${question.question}`),
  );
  return lines.join("\n").trimEnd().concat("\n");
}

/* ─── Questions and answers ─────────────────────────────────────────────────────────────────── */

export function questionsOf(output: ManagerOnboardOutput): OnboardingQuestionDto[] {
  return output.questions.slice(0, ONBOARDING_LIMITS.questions).map((question, index) => ({
    id: `q${index + 1}`,
    field: question.field,
    question: question.question.trim(),
    answer: null,
  }));
}

/** "Beans, pods and brewing gear" → ["Beans", "pods", "brewing gear"]. */
export function splitAnswer(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/,|;|\n|\band\b|•|\|/)
    .map((part) =>
      part
        .trim()
        .replace(/^[-*]\s*/, "")
        .replace(/[.\s]+$/, ""),
    )
    .filter((part) => {
      if (!part || part.length > ONBOARDING_LIMITS.itemChars) return false;
      const key = fold(part);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, ONBOARDING_LIMITS.listItems);
}

const FONT_NAMES: ReadonlyArray<[RegExp, BrandFont]> = [
  [/\bpoppins\b/i, "POPPINS"],
  [/\bspace\s*grotesk\b/i, "SPACE_GROTESK"],
  [/\binter\b/i, "INTER"],
  [/\bjetbrains(?:\s*mono)?\b/i, "JETBRAINS_MONO"],
  [/\btajawal\b/i, "TAJAWAL"],
];

const PLATFORM_NAMES: ReadonlyArray<[RegExp, Platform]> = [
  [/\binstagram\b/i, "INSTAGRAM"],
  [/\bfacebook\b/i, "FACEBOOK"],
  [/\btik\s?tok\b/i, "TIKTOK"],
];

export interface AnswerInput {
  id: string;
  answer: string;
}

export interface AppliedAnswers {
  fields: OnboardingFields;
  questions: OnboardingQuestionDto[];
  /** Ids that name no question of this proposal. */
  unknown: string[];
  /** Fields the answers filled. */
  filled: OnboardingFieldKey[];
}

/**
 * Fills the fields from the team's answers, without a model: the answer is the value (split into
 * items for a list, read for hex codes, font or platform names where the field wants those), its
 * source is the answer itself. A question for a kept field is never asked, so no lock is crossed.
 */
export function applyAnswers(
  fields: OnboardingFields,
  questions: readonly OnboardingQuestionDto[],
  answers: readonly AnswerInput[],
  client: ClientProfileNow,
): AppliedAnswers {
  const next: OnboardingFields = structuredClone(fields);
  const nextQuestions = questions.map((question) => ({ ...question }));
  const unknown: string[] = [];
  const filled: OnboardingFieldKey[] = [];
  for (const { id, answer } of answers) {
    const question = nextQuestions.find((candidate) => candidate.id === id);
    if (!question) {
      unknown.push(id);
      continue;
    }
    const text = answer.trim();
    question.answer = text;
    const source: OnboardingSource = {
      kind: "answer",
      ref: id,
      page: 0,
      quote: text.slice(0, ONBOARDING_LIMITS.quoteChars),
    };
    const label = "your answer";
    const key = question.field;
    const textField = next.texts.find((field) => field.key === key);
    const listField = next.lists.find((field) => field.key === key);
    if (textField && textField.state !== "kept") {
      textField.proposed = text.slice(0, ONBOARDING_LIMITS.textChars);
      textField.source = source;
      textField.sourceLabel = label;
      textField.state = stateOf(false, false, textField.current.trim() === "");
      filled.push(key);
    } else if (listField && listField.state !== "kept") {
      const items = splitAnswer(text);
      if (items.length === 0) continue;
      listField.proposed = items;
      listField.source = source;
      listField.sourceLabel = label;
      listField.state = stateOf(false, false, listField.current.length === 0);
      filled.push(key);
    } else if (key === "palette" && next.palette.state !== "kept") {
      const hexes = [
        ...new Set((text.match(/#[0-9A-Fa-f]{6}\b/g) ?? []).map((h) => h.toUpperCase())),
      ];
      if (hexes.length === 0) continue;
      const proposed: typeof next.palette.proposed = {};
      PALETTE_SLOTS.forEach((slot, index) => {
        const hex = hexes[index];
        if (hex) proposed[slot] = hex;
      });
      next.palette = { ...next.palette, proposed, source, sourceLabel: label, state: "update" };
      filled.push(key);
    } else if (key === "typography" && next.typography.state !== "kept") {
      const named = FONT_NAMES.filter(([pattern]) => pattern.test(text)).map(([, font]) => font);
      if (named.length === 0) continue;
      next.typography = {
        ...next.typography,
        proposed: { display: named[0]!, body: named[1] ?? named[0]! },
        source,
        sourceLabel: label,
        state: "update",
      };
      filled.push(key);
    } else if (key === "platforms" && next.platforms.state !== "kept") {
      const items = PLATFORM_NAMES.filter(([pattern]) => pattern.test(text)).map(([, p]) => p);
      if (items.length === 0) continue;
      next.platforms = {
        ...next.platforms,
        proposed: items,
        source,
        sourceLabel: label,
        state: "update",
      };
      filled.push(key);
    }
  }
  if (next.skillFile.state !== "kept") {
    next.skillFile.proposed = composeSkillFile(client.name, next, nextQuestions);
  }
  return { fields: next, questions: nextQuestions, unknown, filled };
}

/** The answered questions as discovery answers, so every agent reads them from the brand block. */
export function answersAsDiscovery(questions: readonly OnboardingQuestionDto[]): DiscoveryAnswer[] {
  return questions
    .filter(
      (question): question is OnboardingQuestionDto & { answer: string } =>
        question.answer !== null,
    )
    .map((question) => ({
      section: "Onboarding",
      question: question.question,
      answer: question.answer,
    }));
}

/* ─── Runs ──────────────────────────────────────────────────────────────────────────────────── */

/** The material a run read, as one string: a later run over the same set has nothing new. */
export function sourceKeyOf(website: string | null, uploads: readonly string[]): string {
  return [website ?? "", ...[...uploads].sort()].join("|");
}

/** The one Manager message in the client's thread: what was read, and the questions. */
export function questionsMessage(
  clientName: string,
  read: { files: number; website: boolean },
  questions: readonly OnboardingQuestionDto[],
): string {
  const what = [
    read.files > 0 ? `${read.files} ${read.files === 1 ? "file" : "files"}` : null,
    read.website ? "the website" : null,
  ].filter(Boolean);
  const opening =
    what.length > 0
      ? `I read ${what.join(" and ")} for ${clientName} and proposed its profile; it waits on the Profile tab.`
      : `There is nothing on ${clientName}'s shelf yet, so the profile is open.`;
  if (questions.length === 0) return `${opening} Nothing is left to ask.`;
  const asked = questions.map((question, index) => `${index + 1}. ${question.question}`);
  return [
    `${opening} ${questions.length === 1 ? "One thing" : `${questions.length} things`} the material does not say:`,
    ...asked,
    ONBOARDING_QUESTIONS_CLOSING,
  ].join("\n");
}

/** The label for a field, for messages and refusals. */
export function fieldLabel(key: OnboardingFieldKey | "skillFile" | "logo"): string {
  if (key === "skillFile") return "Skill file";
  if (key === "logo") return "Logo";
  return ONBOARDING_FIELD_LABEL[key];
}
