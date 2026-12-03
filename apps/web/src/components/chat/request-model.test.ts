import { describe, expect, it } from "vitest";
import {
  asRequest,
  finishedRequest,
  isUntouched,
  kindOfRequest,
  nextOpenLine,
  READY_REQUESTS,
  withPostLanguage,
  withQuestion,
} from "./request-model";

const REEL =
  "A reel about: \nThe goal: \nWhat must appear: \nHow it ends: \nWhere and when it is posted: ";

describe("a ready request", () => {
  it("is its lines to fill in, with the cursor on the first", () => {
    expect(asRequest("", "reel")).toEqual({ text: REEL, caret: "A reel about: ".length });
    expect(kindOfRequest(REEL)).toBe("reel");
    expect(isUntouched(REEL)).toBe(true);
    for (const { kind } of READY_REQUESTS) {
      expect(kindOfRequest(asRequest("", kind).text), kind).toBe(kind);
    }
  });

  it("takes what was already typed as what it is about, and keeps the rest", () => {
    const { text, caret } = asRequest("  the new rolls\nthey are clear", "story");
    expect(text).toBe(
      "A story about: the new rolls\nWhat must appear: \nHow it ends: \nWhere and when it is posted: \nthey are clear",
    );
    expect(text.slice(0, caret)).toBe("A story about: the new rolls\nWhat must appear: ");
    // Home's "Start a campaign" opens the box with half a sentence, which isn't a subject.
    expect(asRequest("Plan a campaign about ", "reel").text).toBe(REEL);
  });

  it("keeps the answers when the kind changes, also those the new kind has no line for", () => {
    const filled = REEL.replace("about: ", "about: rolls").replace("ends: ", "ends: the number");
    expect(asRequest(filled, "post").text).toBe(
      "A post about: rolls\nThe goal: \nWhat must appear: \nWhere and when it is posted: \nHow it ends: the number",
    );
    const back = asRequest(asRequest(filled, "post").text, "reel").text;
    expect(back).toBe(filled);
  });

  it("is sent without the lines nobody filled in", () => {
    expect(finishedRequest(REEL)).toBe("");
    expect(finishedRequest(REEL.replace("about: ", "about: rolls"))).toBe("A reel about: rolls");
    // Without a subject it still says what it is.
    expect(finishedRequest(REEL.replace("goal: ", "goal: more orders"))).toBe(
      "A reel\nThe goal: more orders",
    );
  });

  it("leaves any other message exactly as typed", () => {
    const typed = "  a reel about rolls \n\n the goal is orders  ";
    expect(finishedRequest(typed)).toBe(typed);
    expect(kindOfRequest(typed)).toBeNull();
  });

  it("finds the next line to fill in, after the one the cursor is on", () => {
    const text = REEL.replace("about: ", "about: rolls");
    const first = nextOpenLine(text, 3, []);
    expect(text.slice(0, first!)).toBe("A reel about: rolls\nThe goal: ");
    expect(nextOpenLine(text, text.length, [])).toBeNull();
    expect(nextOpenLine("just words", 0, [], true)).toBeNull();
  });
});

describe("the questions a clearer version comes back with", () => {
  const question = "When should it go out?";

  it("are answered on a line of their own, and left out when they aren't", () => {
    const { text, caret } = withQuestion("A reel about rolls.\n", question);
    expect(text).toBe("A reel about rolls.\nWhen should it go out? ");
    expect(caret).toBe(text.length);
    expect(finishedRequest(text, [question])).toBe("A reel about rolls.");
    expect(finishedRequest(`${text}Thursday`, [question])).toBe(`${text}Thursday`);
  });
});

describe("the language of the posts", () => {
  it("is one line at the end, and nothing for the client's usual", () => {
    expect(withPostLanguage("A reel about rolls ", "egyptian")).toBe(
      "A reel about rolls\nLanguage of the posts: Egyptian Arabic",
    );
    expect(withPostLanguage("A reel about rolls ", null)).toBe("A reel about rolls ");
  });
});
