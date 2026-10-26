/*
 * The small markdown a contract is written in (Phase 2, unit F): headings, paragraphs, lists, bold
 * and italics, and a backslash to show a * or _ as itself. Nothing else is understood and nothing
 * is ever HTML: the parser returns plain text runs, and ContractText renders them as React text,
 * so a contract's words can never become markup, a link or a script.
 */

export interface InlineRun {
  text: string;
  bold: boolean;
  italic: boolean;
}

export type ContractBlock =
  | { type: "heading"; level: 1 | 2 | 3; runs: InlineRun[] }
  | { type: "paragraph"; runs: InlineRun[] }
  | { type: "list"; ordered: boolean; items: InlineRun[][] };

/*
 * An escape; **bold**; *italic*; _italic_. A marker opens only before a non-space and closes only
 * after one, and _ only at word edges, so "2 * 3" and snake_case stay as typed.
 */
const INLINE =
  /\\([\\*_])|\*\*(?=\S)((?:\\.|[^\\])+?)(?<=\S)\*\*|\*(?=[^\s*])((?:\\.|[^\\*])+?)(?<=\S)\*|(?<![A-Za-z0-9])_(?=[^\s_])((?:\\.|[^\\_])+?)(?<=\S)_(?![A-Za-z0-9])/;

function pushRun(runs: InlineRun[], text: string, bold: boolean, italic: boolean) {
  if (!text) return;
  const last = runs.at(-1);
  if (last && last.bold === bold && last.italic === italic) last.text += text;
  else runs.push({ text, bold, italic });
}

/** The runs of one block's text; markers that don't pair up stay as typed. */
export function parseInline(text: string, bold = false, italic = false): InlineRun[] {
  const runs: InlineRun[] = [];
  let rest = text;
  while (rest) {
    const match = INLINE.exec(rest);
    if (!match) {
      pushRun(runs, rest, bold, italic);
      break;
    }
    pushRun(runs, rest.slice(0, match.index), bold, italic);
    const [whole, escaped, strong, emphasis, underscored] = match;
    if (escaped !== undefined) pushRun(runs, escaped, bold, italic);
    else {
      const inner =
        strong !== undefined
          ? parseInline(strong, true, italic)
          : parseInline(emphasis ?? underscored ?? "", bold, true);
      for (const run of inner) pushRun(runs, run.text, run.bold, run.italic);
    }
    rest = rest.slice(match.index + whole.length);
  }
  return runs;
}

const HEADING = /^(#{1,6})\s+(.*\S)\s*$/;
const BULLET = /^\s*[-*]\s+(.*\S)\s*$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*\S)\s*$/;

/** The blocks of a contract's text: a blank line ends a paragraph or a list. */
export function parseContractMarkdown(source: string): ContractBlock[] {
  const blocks: ContractBlock[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: InlineRun[][] } | null = null;

  const endParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ type: "paragraph", runs: parseInline(paragraph.join("\n")) });
      paragraph = [];
    }
  };
  const endList = () => {
    if (list) {
      blocks.push({ type: "list", ...list });
      list = null;
    }
  };

  for (const line of source.split(/\r?\n/)) {
    const heading = HEADING.exec(line);
    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    if (!line.trim()) {
      endParagraph();
      endList();
    } else if (heading) {
      endParagraph();
      endList();
      blocks.push({
        type: "heading",
        level: Math.min(heading[1]!.length, 3) as 1 | 2 | 3,
        runs: parseInline(heading[2]!),
      });
    } else if (bullet || numbered) {
      endParagraph();
      const ordered = numbered !== null && bullet === null;
      if (list && list.ordered !== ordered) endList();
      list ??= { ordered, items: [] };
      list.items.push(parseInline((bullet ?? numbered)![1]!));
    } else {
      endList();
      paragraph.push(line.trim());
    }
  }
  endParagraph();
  endList();
  return blocks;
}
