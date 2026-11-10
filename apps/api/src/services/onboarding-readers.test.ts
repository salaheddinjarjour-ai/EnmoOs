import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  READ_LIMITS,
  UnreadableError,
  contentText,
  decodeXml,
  documentKindOf,
  parseCMap,
  readDocument,
  zipEntries,
  zipRead,
} from "./onboarding-readers";

const fixture = (name: string) =>
  readFileSync(new URL(`../../test/fixtures/onboarding/${name}`, import.meta.url));

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

describe("documentKindOf", () => {
  it("reads the kind from the type, with the name breaking a tie", () => {
    expect(documentKindOf("application/pdf", "x.pdf")).toBe("pdf");
    expect(documentKindOf(DOCX, "x.docx")).toBe("docx");
    expect(documentKindOf(PPTX, "x.pptx")).toBe("pptx");
    expect(documentKindOf(XLSX, "x.xlsx")).toBe("xlsx");
    expect(documentKindOf("text/csv", "x.csv")).toBe("csv");
    expect(documentKindOf("text/plain", "export.csv")).toBe("csv");
    expect(documentKindOf("text/plain", "notes.txt")).toBe("text");
    expect(documentKindOf("text/markdown", "notes.md")).toBe("text");
    expect(documentKindOf("image/png; charset=binary", "logo.png")).toBe("image");
    expect(documentKindOf("video/mp4", "clip.mp4")).toBe("video");
    expect(documentKindOf("audio/mpeg", "note.mp3")).toBe("audio");
    expect(documentKindOf("application/zip", "x.zip")).toBeNull();
  });
});

describe("PDF", () => {
  it("reads the pages in order, literal strings, Flate and raw streams, and TJ word gaps", () => {
    const { pages } = readDocument("pdf", fixture("brand-guide.pdf"));
    expect(pages.map((page) => [page.page, page.label])).toEqual([
      [1, "p. 1"],
      [2, "p. 2"],
    ]);
    expect(pages[0]!.text.split("\n")).toEqual([
      "Qahwa Co brand guide",
      "About us: We roast small batches of coffee in Dubai every Thursday.",
      "Audience: Office workers in Dubai who want better coffee than the chain next door.",
      "Tone of voice: Warm and short. We talk about craft, never about deals.",
      "Never say: cheap, discount, best in the world",
    ]);
    expect(pages[1]!.text.split("\n")).toEqual([
      "Colours: primary #7A4B2A, cream #F5E6D3, accent #D9822B",
      "Fonts: Poppins for headlines, Inter for body text",
      "Platforms: Instagram and TikTok",
      "Competitors: Chain Coffee, Bean Barn",
    ]);
    // The same bytes read the same way every time.
    expect(readDocument("pdf", fixture("brand-guide.pdf")).pages).toEqual(pages);
  });

  it("decodes glyph ids through the ToUnicode map, with the objects packed in an object stream", () => {
    const { pages } = readDocument("pdf", fixture("tounicode.pdf"));
    expect(pages).toEqual([
      {
        page: 1,
        label: "p. 1",
        text: "Goals: Sell out the Thursday roast, Grow the subscription\nThemes: the roastery, the people, the morning ritual",
      },
    ]);
  });

  it("says why a PDF cannot be read instead of returning nothing", () => {
    expect(() => readDocument("pdf", fixture("broken.pdf"))).toThrow(UnreadableError);
    expect(() => readDocument("pdf", fixture("broken.pdf"))).toThrow(/No pages/);
    expect(() => readDocument("pdf", Buffer.from("hello"))).toThrow(/not a PDF/);
    const encrypted = Buffer.from(
      "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Encrypt 9 0 R >>\n",
    );
    expect(() => readDocument("pdf", encrypted)).toThrow(/password/);
    const pictures = Buffer.from(
      "%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj\n",
    );
    expect(() => readDocument("pdf", pictures)).toThrow(/No text was found/);
    const big = Buffer.alloc(READ_LIMITS.fileBytes + 1);
    expect(() => readDocument("pdf", big)).toThrow(/larger than/);
  });

  it("parses bfchar and bfrange maps, and reads mixed content operators", () => {
    const cmap = parseCMap(
      "1 begincodespacerange <00> <FF> endcodespacerange\n2 beginbfchar <41> <0061> <42> <0062> endbfchar\n1 beginbfrange <43> <45> <0063> endbfrange",
    );
    expect(cmap.lengths).toEqual([1]);
    expect([0x41, 0x42, 0x43, 0x44, 0x45].map((code) => cmap.map.get(code))).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
    const fonts = new Map([["F1", { map: cmap.map, lengths: [1] }]]);
    const lines = contentText(
      "BT /F1 10 Tf (ABC) Tj [(D) -300 (E)] TJ T* <4142> Tj % a comment\n/Span << /MCID 1 >> BDC (A\\)B) ' EMC ET",
      fonts,
    );
    expect(lines).toEqual(["abcd e", "ab", "a)b"]);
    // A font with no map shows its bytes as text; two-byte glyph ids with no map say nothing.
    expect(contentText("BT /F9 1 Tf (Hi \\(there\\)) Tj ET", new Map())).toEqual(["Hi (there)"]);
    expect(
      contentText("BT /F2 1 Tf <00010002> Tj ET", new Map([["F2", { map: null, lengths: [2] }]])),
    ).toEqual([]);
  });
});

describe("Office files", () => {
  it("reads a Word file as paragraphs, with its page break", () => {
    const { pages } = readDocument("docx", fixture("positioning.docx"));
    expect(pages.map((page) => page.label)).toEqual(["p. 1", "p. 2"]);
    expect(pages[0]!.text.split("\n")).toEqual([
      "Qahwa Co positioning",
      "Audience: Office workers in Dubai who want better coffee than the chain next door.",
      "Products: Espresso beans, Filter beans & Cold brew cans",
    ]);
    expect(pages[1]!.text.split("\n")).toEqual([
      "Imagery: Hands at the roaster, morning light, no stock photos.",
      "Never show: competitor cups, plastic straws",
    ]);
  });

  it("reads a deck slide by slide, in number order", () => {
    const { pages } = readDocument("pptx", fixture("deck.pptx"));
    expect(pages.map((page) => [page.page, page.label])).toEqual([
      [1, "slide 1"],
      [2, "slide 2"],
      [10, "slide 10"],
    ]);
    expect(pages[0]!.text).toBe(
      "Qahwa Co\nGoals: Sell out the Thursday roast, Grow the subscription",
    );
    expect(pages[1]!.text).toBe("Competitors: Chain Coffee & Bean Barn");
  });

  it("reads a workbook sheet by sheet in workbook order, shared and inline strings and numbers", () => {
    const { pages } = readDocument("xlsx", fixture("products.xlsx"));
    expect(pages.map((page) => page.label)).toEqual(["sheet Products", "sheet Plan"]);
    expect(pages[0]!.text.split("\n")).toEqual([
      "Product\tPrice AED",
      "Espresso beans\t55",
      "Filter beans\t48",
      "Cold brew cans\t12",
      "Products: Espresso beans, Filter beans, Cold brew cans",
    ]);
    expect(pages[1]!.text.split("\n")).toEqual([
      "Goals: Sell out the Thursday roast, Grow the subscription",
      "Platforms: Instagram, Facebook",
    ]);
  });

  it("refuses what is not an Office file, with a reason", () => {
    expect(() => readDocument("docx", Buffer.from("plain text"))).toThrow(/not a zip/);
    expect(() => readDocument("docx", fixture("deck.pptx"))).toThrow(/no Word document/);
    expect(() => readDocument("pptx", fixture("positioning.docx"))).toThrow(/no slides/);
    expect(() => readDocument("xlsx", fixture("deck.pptx"))).toThrow(/no worksheet/);
  });

  it("reads zip entries from the central directory", () => {
    const bytes = fixture("deck.pptx");
    const entries = zipEntries(bytes);
    expect([...entries.keys()]).toContain("ppt/slides/slide1.xml");
    const slide = zipRead(bytes, entries.get("ppt/slides/slide1.xml")!).toString("utf8");
    expect(slide).toContain("<a:t>Qahwa Co</a:t>");
  });

  it("decodes XML entities", () => {
    expect(decodeXml("A &amp; B &lt;c&gt; &#169; &#x41; &quot;q&quot; &unknown;")).toBe(
      'A & B <c> © A "q" &unknown;',
    );
  });
});

describe("CSV and text", () => {
  it("reads a CSV as one sheet of tab-separated rows", () => {
    const { pages } = readDocument("csv", fixture("products.csv"));
    expect(pages).toEqual([
      {
        page: 1,
        label: "sheet 1",
        text: "Question\tAnswer\nStyle keywords\twarm, handmade, morning\nCompetitors\tChain Coffee; Bean Barn",
      },
    ]);
    expect(() => readDocument("csv", Buffer.from("a,�b"))).toThrow(/UTF-8/);
  });

  it("reads plain text, in pages of a few thousand characters", () => {
    const { pages } = readDocument("text", fixture("notes.txt"));
    expect(pages).toEqual([
      {
        page: 1,
        label: "p. 1",
        text: "Call notes\nKeywords: warm, handmade, morning\nAvoid showing: plastic straws",
      },
    ]);
    const long = Array.from({ length: 300 }, (_, i) => `line ${i} ${"x".repeat(30)}`).join("\n");
    const paged = readDocument("text", Buffer.from(long)).pages;
    expect(paged.length).toBeGreaterThan(1);
    expect(paged.map((page) => page.text).join("\n")).toBe(long);
  });

  it("gives pictures, videos and voice notes no pages: they are read elsewhere", () => {
    expect(readDocument("image", fixture("logo.png"))).toEqual({ kind: "image", pages: [] });
    expect(readDocument("video", fixture("founder-clip.mp4"))).toEqual({
      kind: "video",
      pages: [],
    });
  });
});
