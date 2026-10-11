import { PLATFORM_LABEL, formatContractMoney, type Platform, type PostType } from "@enmo/shared";

/*
 * The text a new contract starts from (Phase 2, unit F): a markdown template filled from the
 * client, the campaign's brief and the approved plan's deliverables and dates, with the fee,
 * currency and term as fields. Pure: services/contracts.ts reads the rows and calls this. It is a
 * starting point for a person to read and edit before sending, not legal advice. Only what the
 * client page's renderer understands is used (headings, paragraphs, lists, bold, italics).
 */

export const CONTRACT_AGENCY_NAME = "ENMO";

/** The parts a person has to write themselves are marked {{like this}}; a contract can't be sent while any remain. */
const PLACEHOLDER = /\{\{[^{}]*\}\}/g;

export function unfilledPlaceholders(body: string): string[] {
  return [...new Set(body.match(PLACEHOLDER) ?? [])];
}

/** The most posts the schedule lists one by one; a bigger plan gets a summary line. */
const SCHEDULE_MAX_ROWS = 40;

const POST_NOUN: Readonly<Record<PostType, readonly [string, string]>> = {
  REEL: ["reel", "reels"],
  TIKTOK: ["TikTok video", "TikTok videos"],
  CAROUSEL: ["carousel", "carousels"],
  STATIC: ["static post", "static posts"],
  STORY: ["story", "stories"],
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** "2027-02-08" as "8 February 2027". */
export function longDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const name = MONTHS[(month ?? 0) - 1];
  return name && day && year ? `${day} ${name} ${year}` : isoDate;
}

/** "ENMO-2026-0007", the next one after `latest` (the highest number of that year so far). */
export function nextContractNumber(year: number, latest: string | null): string {
  const prefix = `ENMO-${year}-`;
  const last = latest?.startsWith(prefix) ? Number(latest.slice(prefix.length)) : 0;
  return `${prefix}${String(Number.isInteger(last) ? last + 1 : 1).padStart(4, "0")}`;
}

/** One line of a client-supplied name or text, with the characters markdown would act on escaped. */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\*_]/g, "\\$&");
}

export interface PlannedDeliverable {
  type: PostType;
  platforms: readonly Platform[];
  /** `YYYY-MM-DD`. */
  targetDate: string;
}

export interface ContractTemplateInput {
  number: string;
  clientName: string;
  campaignName: string | null;
  objective: string | null;
  /** The plan's posts; empty for a general agreement with no campaign. */
  deliverables: readonly PlannedDeliverable[];
  currency: string;
  amountMinor: number | null;
  startsOn: string | null;
  endsOn: string | null;
}

export function defaultContractTitle(campaignName: string | null): string {
  return campaignName ? `Service agreement: ${campaignName}` : "Service agreement";
}

/** The term a campaign suggests: its brief's window, else the first and last day the plan posts. */
export function suggestedTerm(
  window: { start: string; end: string } | null,
  deliverables: readonly Pick<PlannedDeliverable, "targetDate">[],
): { startsOn: string | null; endsOn: string | null } {
  if (window) return { startsOn: window.start, endsOn: window.end };
  const dates = deliverables.map((post) => post.targetDate).sort();
  return { startsOn: dates[0] ?? null, endsOn: dates.at(-1) ?? null };
}

const listOf = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

function deliverableLines(deliverables: readonly PlannedDeliverable[]): string[] {
  const counts = new Map<PostType, number>();
  for (const post of deliverables) counts.set(post.type, (counts.get(post.type) ?? 0) + 1);
  const lines = [...counts].map(([type, count]) => {
    const [one, many] = POST_NOUN[type];
    return `- ${count} ${count === 1 ? one : many}`;
  });

  const ordered = [...deliverables].sort((a, b) => a.targetDate.localeCompare(b.targetDate));
  const first = ordered[0];
  const last = ordered.at(-1);
  if (!first || !last) return lines;
  lines.push("", "Planned schedule:", "");
  if (ordered.length > SCHEDULE_MAX_ROWS) {
    lines.push(
      `The ${ordered.length} posts are planned between ${longDate(first.targetDate)} and ${longDate(last.targetDate)}.`,
    );
    return lines;
  }
  for (const post of ordered) {
    const where = listOf(post.platforms.map((platform) => PLATFORM_LABEL[platform]));
    lines.push(`- ${longDate(post.targetDate)}: ${POST_NOUN[post.type][0]} for ${where}`);
  }
  return lines;
}

function termSentence({ startsOn, endsOn }: Pick<ContractTemplateInput, "startsOn" | "endsOn">) {
  if (startsOn && endsOn) {
    return `This agreement runs from ${longDate(startsOn)} to ${longDate(endsOn)}.`;
  }
  if (startsOn) {
    return `This agreement starts on ${longDate(startsOn)} and continues until either side ends it in writing.`;
  }
  return "This agreement starts when the client accepts it and continues until either side ends it in writing.";
}

export function renderContractBody(input: ContractTemplateInput): string {
  const client = escapeMarkdown(input.clientName);
  const fee =
    input.amountMinor === null
      ? "The fee for this work is {{the fee}}."
      : `The fee for this work is **${formatContractMoney(input.amountMinor, input.currency)}**.`;
  const work = input.campaignName
    ? `The agency will plan, produce and publish social media content for the client's campaign "${escapeMarkdown(input.campaignName)}".`
    : "The agency will provide the social media services for the client that are described here: {{describe the services}}.";
  const details = [
    input.objective ? `Objective: ${escapeMarkdown(input.objective)}` : null,
    input.deliverables.length > 0
      ? `Platforms: ${listOf([...new Set(input.deliverables.flatMap((post) => post.platforms))].map((platform) => PLATFORM_LABEL[platform]))}`
      : null,
  ].filter((line): line is string => line !== null);
  const deliverables =
    input.deliverables.length > 0
      ? ["The agency will deliver:", "", ...deliverableLines(input.deliverables)]
      : ["The agency will deliver the content listed here: {{list the deliverables}}."];

  return [
    "# Service agreement",
    "",
    `**Agreement number:** ${input.number}`,
    "",
    `This agreement is between **${CONTRACT_AGENCY_NAME}** (the agency) and **${client}** (the client). It covers the work described below.`,
    "",
    "## 1. The work",
    "",
    work,
    ...(details.length > 0 ? ["", ...details.flatMap((line) => [line, ""]).slice(0, -1)] : []),
    "",
    "## 2. Deliverables and schedule",
    "",
    ...deliverables,
    "",
    "Dates are targets. A date moves when the client's approval or materials arrive late.",
    "",
    "## 3. Fee and payment",
    "",
    fee,
    "",
    "The agency invoices the client, and each invoice is payable within 14 days of its date.",
    "",
    "## 4. Term",
    "",
    termSentence(input),
    "",
    "## 5. Approvals and changes",
    "",
    "The agency prepares content for the client's approval and publishes it only once it is approved. Work beyond the deliverables above is agreed in writing first, and may change the fee and the dates.",
    "",
    "## 6. Content and confidentiality",
    "",
    "The client keeps ownership of its own brand and materials, and may use the content made for it once the fee is paid. Each side keeps the other's confidential information private.",
    "",
    "## 7. Accepting this agreement",
    "",
    "The client accepts this agreement by typing its full name on the agreement page and choosing I agree. The agency keeps a copy of the agreement exactly as the client read it, with the name, the time and the internet address of the person who accepted.",
    "",
  ].join("\n");
}
