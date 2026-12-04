import {
  defaultVisualStyle,
  readByRules,
  validateImprove,
  validateRead,
  type ImproveInput,
  type ReadInput,
  type ReadOutput,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { mockImprove, mockRead } from "../src/llm/mock/read";
import {
  MANAGER_IMPROVE_SYSTEM_PROMPT,
  MANAGER_READ_SYSTEM_PROMPT,
  renderReadUserMessage,
} from "../src/prompts/index";

const brand: ReadInput["brand"] = {
  clientId: "c1",
  name: "Barada Pack",
  timezone: "Africa/Cairo",
  brandVoice: "Egyptian Arabic, plain.",
  bannedWords: [],
  visualStyle: defaultVisualStyle(),
  platforms: ["INSTAGRAM"],
};

const input = (message: string, over: Partial<ReadInput> = {}): ReadInput => ({
  message,
  brand,
  picture: null,
  chosen: null,
  changing: false,
  photos: [{ id: "photo1", label: "Clear roll on its core" }],
  thread: [],
  ...over,
});

const PICTURE = { description: "A clear roll on a table.", aspectRatio: "9:16" as const };

const reading = (over: Partial<ReadOutput> = {}): ReadOutput => ({
  intent: "image",
  newPicture: true,
  picture: "A large clear PET roll on a wooden table in soft daylight.",
  change: "",
  aspectRatio: "keep",
  photoIds: ["photo1"],
  modest: true,
  understood: "صورة لرول شفاف على طاولة خشب.",
  ...over,
});

const paths = (output: ReadOutput, given: ReadInput) =>
  validateRead(output, given).map((issue) => issue.path);

describe("reading a message", () => {
  it("accepts a picture with its description and the client's own photo", () => {
    expect(validateRead(reading(), input("بدي صورة لرول شفاف على طاولة خشب"))).toEqual([]);
  });

  it("sends back a picture without a description, an unknown photo and an ignored choice", () => {
    expect(paths(reading({ picture: " " }), input("صورة"))).toEqual(["picture"]);
    expect(paths(reading({ photoIds: ["photo9"] }), input("صورة"))).toEqual(["photoIds.0"]);
    expect(paths(reading({ intent: "campaign" }), input("صورة", { chosen: "image" }))).toEqual([
      "intent",
    ]);
  });

  it("needs no description for what it refuses", () => {
    expect(paths(reading({ picture: "", photoIds: [], modest: false }), input("صورة"))).toEqual([]);
  });

  it("holds a change to a picture that is there, and a named one to being changed", () => {
    const change = "Make the light brighter.";
    expect(paths(reading({ newPicture: false, change }), input("خليها افتح"))).toEqual([
      "newPicture",
    ]);
    const named = input("خليها افتح", { picture: PICTURE, changing: true });
    expect(paths(reading({ newPicture: true }), named)).toEqual(["newPicture"]);
    expect(paths(reading({ newPicture: false, change }), named)).toEqual([]);
    // The model keeps what it sees in the picture, so a change without its order changes nothing.
    expect(paths(reading({ newPicture: false }), named)).toEqual(["change"]);
  });

  it("sends back a woman's hair described as modest, but not a hijab that covers it", () => {
    const given = input("صورة ست بتشتري قهوة");
    const shown = "A young woman with long hair holding a clear box.";
    expect(paths(reading({ picture: shown }), given)).toEqual(["modest"]);
    const covered = "A woman in a hijab that covers her hair, holding a clear box.";
    expect(paths(reading({ picture: covered }), given)).toEqual([]);
  });

  it("tells the model that dialect, a short wish and a video are none of them unclear", () => {
    expect(MANAGER_READ_SYSTEM_PROMPT).toContain("Never because the words are dialect");
    expect(MANAGER_READ_SYSTEM_PROMPT).toContain('A video is always this and never "image"');
    expect(MANAGER_READ_SYSTEM_PROMPT).not.toContain("${");
    expect(MANAGER_IMPROVE_SYSTEM_PROMPT).not.toContain("${");
  });

  it("gives the model the picture, the photos and the choice", () => {
    const shown = renderReadUserMessage(
      input("خليها افتح", { picture: PICTURE, changing: true, chosen: "image" }),
    );
    expect(shown).toContain("A clear roll on a table.");
    expect(shown).toContain("- photo1: Clear roll on its core");
    expect(shown).toContain("Chosen by the person: image");
    expect(shown).toContain("Changing a picture they named: yes");
  });
});

describe("the rules it falls back on", () => {
  it("read a new picture, a change and a logo as before", () => {
    expect(readByRules(input("a photo of the shop front"))).toMatchObject({
      intent: "image",
      newPicture: true,
      picture: "a photo of the shop front",
      aspectRatio: "1:1",
    });
    expect(readByRules(input("make it warmer", { picture: PICTURE }))).toMatchObject({
      intent: "image",
      newPicture: false,
      picture: "A clear roll on a table.\nThen changed: make it warmer",
      change: "make it warmer",
      aspectRatio: "9:16",
    });
    expect(readByRules(input("design me a logo")).intent).toBe("logo");
    expect(readByRules(input("anything at all", { chosen: "question" })).intent).toBe("question");
  });

  it("keep the contract, as the test model does", () => {
    for (const message of ["a photo of the shop", "plan a campaign", "What is their tone?", "hi"]) {
      const given = input(message);
      expect(validateRead(readByRules(given), given)).toEqual([]);
      expect(validateRead(mockRead(given), given)).toEqual([]);
    }
    const named = input("warmer", { picture: PICTURE, changing: true });
    expect(validateRead(mockRead(named), named)).toEqual([]);
  });
});

describe("improving a request", () => {
  const note: ImproveInput = { text: "بدي ريل للرولات", brand, chosen: null };

  it("keeps the contract in the test model", () => {
    expect(validateImprove(mockImprove(note))).toEqual([]);
  });

  it("sends back an empty request and a list of questions nobody would answer", () => {
    const issues = validateImprove({ text: " ", missing: ["a?", "b?", "c?", "d?"] });
    expect(issues.map((issue) => issue.path)).toEqual(["text", "missing"]);
  });
});
