import { describe, expect, it } from "vitest";
import { bannedWordsNote, describeCopyField } from "./banned-note";

const hit = (term: string, path: string) => ({
  term,
  path,
  index: 0,
  length: term.length,
  match: term,
});

describe("the banned-words revision note", () => {
  it("names each copy field for a person", () => {
    expect(describeCopyField("caption")).toBe("the caption");
    expect(describeCopyField("script.scenes[0].voiceover")).toBe("scene 1's voiceover");
    expect(describeCopyField("script.scenes[2].overlayText")).toBe("scene 3's on-screen text");
    expect(describeCopyField("slides[1].headline")).toBe("slide 2's headline");
    expect(describeCopyField("platformCaptions[1].caption", ["INSTAGRAM", "FACEBOOK"])).toBe(
      "the Facebook caption",
    );
    expect(describeCopyField("platformCaptions[1].caption")).toBe("platform caption 2");
    expect(describeCopyField("hashtags[2]")).toBe("hashtag 3");
    expect(describeCopyField("cta")).toBe("the call to action");
    expect(describeCopyField("")).toBe("the copy");
  });

  it("names the word and where it is used, without JSON paths", () => {
    const note = bannedWordsNote(
      [
        hit("regulars", "caption"),
        hit("regulars", "script.scenes[0].voiceover"),
        hit("regulars", "caption"),
      ],
      ["INSTAGRAM"],
    );
    expect(note).toBe(
      'The client has banned "regulars", and the post uses it in the caption and scene 1\'s voiceover. Rewrite those without it; the whole post is checked again before it goes out.',
    );
    expect(note).not.toMatch(/scenes\[|\.voiceover|→/);
    expect(bannedWordsNote([hit("cheap", "slides[0].body")])).toBe(
      'The client has banned "cheap", and the post uses it in slide 1\'s body. Rewrite that without it; the whole post is checked again before it goes out.',
    );
  });

  it("lists several words, each with its places", () => {
    expect(
      bannedWordsNote(
        [hit("cheap", "caption"), hit("guaranteed", "platformCaptions[0].caption")],
        ["FACEBOOK"],
      ),
    ).toBe(
      'The client has banned "cheap" and "guaranteed": "cheap" is used in the caption; "guaranteed" is used in the Facebook caption. Rewrite those without them; the whole post is checked again before it goes out.',
    );
    expect(bannedWordsNote([])).toBe("");
  });
});
