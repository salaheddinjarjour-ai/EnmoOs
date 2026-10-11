/*
 * The Analyst's part of a client's skill file (Phase 2, unit D). After each weekly analysis it adds
 * what it learned under one heading, one block per week; nothing else in the file is touched, so
 * the team's own sections stay exactly as they wrote them. Pure text in, text out.
 */

export const ANALYST_SECTION = "## What the Analyst learned";
const WEEK_PREFIX = "### Week of ";

export interface AnalystWeek {
  clientName: string;
  /** The week's Monday, "2026-10-05". */
  weekOf: string;
  /** One line per learning the scores back. */
  takeaways: readonly string[];
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

function weekBlock(week: AnalystWeek): string[] {
  return [`${WEEK_PREFIX}${week.weekOf}`, ...week.takeaways.map((t) => `- ${oneLine(t)}`)];
}

/** Splits the Analyst section into the blocks of each week (the lines before the first block stay put). */
function splitBlocks(lines: readonly string[]): { head: string[]; blocks: string[][] } {
  const head: string[] = [];
  const blocks: string[][] = [];
  for (const line of lines) {
    if (line.startsWith(WEEK_PREFIX)) blocks.push([line]);
    else (blocks.length > 0 ? (blocks[blocks.length - 1] as string[]) : head).push(line);
  }
  return { head, blocks };
}

/** Blank lines at the ends of a block are layout, not content. */
const trimBlank = (lines: readonly string[]): string[] => {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start]?.trim()) start++;
  while (end > start && !lines[end - 1]?.trim()) end--;
  return lines.slice(start, end);
};

/**
 * The skill file with this week's learnings in the Analyst's section: a week already there is
 * replaced (a second reading of the same week), and when the file would pass `maxChars` the oldest
 * weeks are dropped first. Null when there is nothing to add, nothing changes, or even the newest
 * week alone would not fit.
 */
export function mergeAnalystWeek(
  content: string,
  week: AnalystWeek,
  maxChars: number,
): string | null {
  if (week.takeaways.length === 0) return null;
  const base = content.trim() ? content.replace(/\s+$/, "") : `# ${week.clientName}`;
  const lines = base.split("\n");
  const start = lines.findIndex((line) => line.trim() === ANALYST_SECTION);

  const before = start === -1 ? lines : lines.slice(0, start);
  let after: string[] = [];
  let section: string[] = [];
  if (start !== -1) {
    const rest = lines.slice(start + 1);
    const next = rest.findIndex((line) => /^## /.test(line));
    section = next === -1 ? rest : rest.slice(0, next);
    after = next === -1 ? [] : rest.slice(next);
  }

  const { head, blocks } = splitBlocks(section);
  const kept = blocks.filter((block) => block[0] !== `${WEEK_PREFIX}${week.weekOf}`);
  const render = (list: readonly string[][]): string => {
    const parts = [
      ...trimBlank(before),
      "",
      ANALYST_SECTION,
      ...(trimBlank(head).length > 0 ? ["", ...trimBlank(head)] : []),
      ...list.flatMap((block) => ["", ...trimBlank(block)]),
      ...(after.length > 0 ? ["", ...trimBlank(after)] : []),
    ];
    return `${parts.join("\n").replace(/^\n+/, "")}\n`;
  };

  let blocksNow = [...kept, weekBlock(week)];
  let next = render(blocksNow);
  while (next.length > maxChars && blocksNow.length > 1) {
    blocksNow = blocksNow.slice(1);
    next = render(blocksNow);
  }
  if (next.length > maxChars) return null;
  return next === content ? null : next;
}
