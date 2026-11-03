import { describe, expect, it } from "vitest";
import { asksForPeople, LOGO_REQUEST, validateLogo, type LogoInput, type LogoOutput } from "../src";

describe("LOGO_REQUEST", () => {
  it.each([
    "I need a logo for my bakery",
    "make a logo for Layali",
    "a logo for our new client",
    "Design us a new logo",
    "can you create a concept logo",
    "logo ideas for a tea house",
    "make me a simple modern logo",
    "صمم لي شعار",
    "ابغى لوجو لمحل قهوة",
    "لوجو جديد",
    "شعار لمطعم",
    "logo ideas for Qahwa",
    "صمم لي شعار لمطعمي",
    "logo for Layali Tea",
  ])("catches %s", (text) => {
    expect(LOGO_REQUEST.test(text)).toBe(true);
  });

  it.each([
    "put our logo on the post",
    "add the logo",
    "add the logo to the reel and make a new post",
    "make the logo bigger on the carousel",
    "make a video with our logo",
    "make a post with logo in the corner",
    "use the logo for the story",
    "حط اللوجو على البوست",
    "اكتب بوست عن القهوة",
    "two reels about cold drinks",
    "announce our new logo on Instagram",
    "post about our new logo launch",
    "write a caption about a logo for the new cafe",
    "منشور عن شعار جديد",
    "reveal the logo next week",
    "our new logo goes live on Sunday",
  ])("leaves %s alone", (text) => {
    expect(LOGO_REQUEST.test(text)).toBe(false);
  });
});

describe("asksForPeople", () => {
  const ask = (about: string, style = "") => asksForPeople({ about, style });

  it.each(["a woman with long hair", "a bride", "a dancer", "bikini", "عروس", "بنت"])(
    "refuses %s in the style line",
    (style) => {
      expect(ask("", style)).toBe(true);
    },
  );

  it("refuses a person asked for in the picture", () => {
    expect(ask("a logo with a woman holding a cup")).toBe(true);
    expect(ask("a picture of a girl")).toBe(true);
    expect(ask("صورة بنت تشرب قهوة")).toBe(true);
  });

  it("lets a real business say who it serves", () => {
    expect(ask("A salon for women")).toBe(false);
    expect(ask("We sell face cream")).toBe(false);
    expect(ask("Wedding dresses for brides")).toBe(false);
    expect(ask("A tea house", "simple and green")).toBe(false);
  });
});

describe("validateLogo", () => {
  const input: LogoInput = { businessName: "Layali", about: "", style: "" };
  const ok = (prompt: string) => ({ concept: "An idea", prompt });
  const three: LogoOutput = {
    ideas: [ok('"Layali" a moon'), ok('"Layali" a cup'), ok('"Layali" written out')],
  };

  it("takes three different prompts with the name", () => {
    expect(validateLogo(three, input)).toEqual([]);
  });

  it("wants exactly three, each different, each with the name as given", () => {
    expect(validateLogo({ ideas: three.ideas.slice(0, 2) }, input)[0]?.path).toBe("ideas");
    const same = { ideas: [three.ideas[0]!, three.ideas[0]!, three.ideas[1]!] };
    expect(validateLogo(same, input).map((issue) => issue.message)).toContain(
      "Make the three ideas different.",
    );
    const misspelt = { ideas: [ok('"Layaly" a moon'), three.ideas[1]!, three.ideas[2]!] };
    expect(validateLogo(misspelt, input)[0]?.path).toBe("ideas.0.prompt");
  });

  it("refuses people in a logo, though a name may hold such a word", () => {
    const person = {
      ideas: [ok('"Layali" a woman holding a cup'), three.ideas[1]!, three.ideas[2]!],
    };
    expect(validateLogo(person, input)[0]?.message).toBe("No people or body parts in a logo.");
    const named = { businessName: "Man Coffee", about: "", style: "" };
    const fine = {
      ideas: [ok('"Man Coffee" a bean'), ok('"Man Coffee" a cup'), ok('"Man Coffee" letters')],
    };
    expect(validateLogo(fine, named)).toEqual([]);
  });
});
