import { describe, expect, it } from "vitest";
import { parseContractMarkdown, parseInline } from "./contract-markdown";

const plain = (text: string) => ({ text, bold: false, italic: false });

describe("parseInline", () => {
  it("reads bold and italics, and leaves plain text alone", () => {
    expect(parseInline("a **b** c *d* e _f_ g")).toEqual([
      plain("a "),
      { text: "b", bold: true, italic: false },
      plain(" c "),
      { text: "d", bold: false, italic: true },
      plain(" e "),
      { text: "f", bold: false, italic: true },
      plain(" g"),
    ]);
  });

  it("nests italics in bold", () => {
    expect(parseInline("**a *b* c**")).toEqual([
      { text: "a ", bold: true, italic: false },
      { text: "b", bold: true, italic: true },
      { text: " c", bold: true, italic: false },
    ]);
  });

  it("shows an escaped marker as itself, even next to a closing one", () => {
    expect(parseInline("A\\*B \\_C\\_ \\\\")).toEqual([plain("A*B _C_ \\")]);
    expect(parseInline("**Foo\\***")).toEqual([{ text: "Foo*", bold: true, italic: false }]);
  });

  it("leaves markers that don't pair up, and snake_case, as typed", () => {
    expect(parseInline("2 * 3 and a_b_c and **open")).toEqual([
      plain("2 * 3 and a_b_c and **open"),
    ]);
  });

  it("keeps anything that looks like markup as plain text", () => {
    const hostile = "<script>alert(1)</script> <img src=x onerror=y> [link](javascript:x)";
    expect(parseInline(hostile)).toEqual([plain(hostile)]);
  });
});

describe("parseContractMarkdown", () => {
  it("splits headings, paragraphs and lists", () => {
    const blocks = parseContractMarkdown(
      [
        "# Service agreement",
        "",
        "First line",
        "second line.",
        "",
        "## 1. The work",
        "",
        "- one",
        "- **two**",
        "",
        "1. first",
        "2. second",
        "",
        "Last.",
      ].join("\n"),
    );
    expect(blocks).toEqual([
      { type: "heading", level: 1, runs: [plain("Service agreement")] },
      { type: "paragraph", runs: [plain("First line\nsecond line.")] },
      { type: "heading", level: 2, runs: [plain("1. The work")] },
      {
        type: "list",
        ordered: false,
        items: [[plain("one")], [{ text: "two", bold: true, italic: false }]],
      },
      { type: "list", ordered: true, items: [[plain("first")], [plain("second")]] },
      { type: "paragraph", runs: [plain("Last.")] },
    ]);
  });

  it("caps heading depth, takes CRLF, and drops empty input", () => {
    expect(parseContractMarkdown("##### Deep\r\n\r\ntext")).toEqual([
      { type: "heading", level: 3, runs: [plain("Deep")] },
      { type: "paragraph", runs: [plain("text")] },
    ]);
    expect(parseContractMarkdown("")).toEqual([]);
    expect(parseContractMarkdown("  \n \n")).toEqual([]);
  });

  it("ends a list when a paragraph follows without a blank line", () => {
    expect(parseContractMarkdown("- a\nthen text")).toEqual([
      { type: "list", ordered: false, items: [[plain("a")]] },
      { type: "paragraph", runs: [plain("then text")] },
    ]);
  });

  it("does not treat a line starting with a number and no space as a list", () => {
    expect(parseContractMarkdown("2027 is the year")).toEqual([
      { type: "paragraph", runs: [plain("2027 is the year")] },
    ]);
  });
});
