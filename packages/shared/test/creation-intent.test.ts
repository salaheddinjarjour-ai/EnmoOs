import { describe, expect, it } from "vitest";
import {
  ANSWER_LIMITS,
  aspectFromText,
  asksForNewImage,
  breaksModesty,
  conversationTitle,
  defaultVisualStyle,
  QUICK_IMAGE_LIMITS,
  QUICK_IMAGE_MODESTY_RULE,
  quickImageEditPrompt,
  quickImageNegativePrompt,
  quickImagePrompt,
  quickImageSubject,
  resolveIntent,
  validateAnswer,
  NO_LETTERING,
  type AnswerInput,
} from "../src/index";

describe("what a message in a conversation asks for", () => {
  it.each([
    ["Make a picture of a latte on a marble table", "image"],
    ["A warm photo of our new croissant", "image"],
    ["I need an illustration of a delivery bike", "image"],
    ["Can you make an image of the shop front?", "image"],
    ["Do a poster of the new menu", "image"],
    ["اعمل صورة لفنجان قهوة", "image"],
    ["من فضلك صمم بوستر للعرض", "image"],
  ])("makes one picture now: %s", (text, intent) => {
    expect(resolveIntent(text)).toBe(intent);
  });

  it.each([
    ["Plan a Ramadan campaign for the bakery", "campaign"],
    ["I need 5 reels about the new branch", "campaign"],
    ["Write three posts for next week", "campaign"],
    ["Make five videos for the opening", "campaign"],
    ["Schedule something for Friday", "campaign"],
    ["اعمل حملة لرمضان", "campaign"],
    ["ابغى خمس فيديوهات للافتتاح", "campaign"],
  ])("plans a campaign first: %s", (text, intent) => {
    expect(resolveIntent(text)).toBe(intent);
  });

  it.each([
    ["What is this client's tone of voice?", "question"],
    ["How many posts did we publish last month?", "question"],
    ["Do they post on Fridays?", "question"],
    ["Is their logo allowed on photos", "question"],
    ["Tell me about their visual style", "question"],
    ["Which words should we avoid in a picture caption?", "question"],
    ["ما هي ألوان العميل؟", "question"],
    ["هل ينشرون يوم الجمعة؟", "question"],
  ])("answers a question: %s", (text, intent) => {
    expect(resolveIntent(text)).toBe(intent);
  });

  it.each([
    ["Ramadan offer"],
    ["Make 3 images of the new cups"],
    ["I want some pictures for the menu"],
    ["Make an image for our Instagram story"],
    ["Design a poster for the launch"],
    ["make it warmer"],
    ["اعمل صور للمنيو"],
    ["   "],
  ])("asks instead of guessing: %s", (text) => {
    expect(resolveIntent(text)).toBe("unclear");
  });

  it("never reads a word about the client as a request for a picture", () => {
    expect(resolveIntent("Give me some background on this client")).not.toBe("image");
    expect(resolveIntent("Describe their visual identity")).not.toBe("image");
    expect(resolveIntent("Announce our photographer")).not.toBe("image");
  });

  it("reads plain words as a change once the conversation has a picture", () => {
    const withImage = { hasImage: true };
    expect(resolveIntent("make it warmer", withImage)).toBe("image");
    expect(resolveIntent("more light, and move the cup to the left", withImage)).toBe("image");
    expect(resolveIntent("خليها أفتح", withImage)).toBe("image");
    // A question stays a question, and a campaign a campaign.
    expect(resolveIntent("What is their tone?", withImage)).toBe("question");
    expect(resolveIntent("Now plan a campaign around it", withImage)).toBe("campaign");
  });

  it("starts no picture for a thank-you, a remark or a word in passing", () => {
    const withImage = { hasImage: true };
    for (const said of [
      "thanks!",
      "ok",
      "perfect",
      "hello",
      "looks great, thank you",
      "nice picture, thanks",
      "I love this image",
      "no, cancel that",
      "stop",
      "never mind",
      "شكرا",
      "تمام",
    ]) {
      expect(resolveIntent(said, withImage), said).toBe("none");
    }
    for (const said of [
      "approve it",
      "download the image",
      "send the picture to the client",
      "use this one for the client",
      "keep it",
      "I want to thank you all",
      "الصورة حلوة شكرا",
      "انشرها",
      // A campaign word about the picture in hand is asked about, not turned into a campaign.
      "post it",
      "publish this",
      "schedule it for Friday",
    ]) {
      expect(resolveIntent(said, withImage), said).toBe("unclear");
    }
    for (const said of [
      "Their profile picture is outdated",
      "Their Instagram photo quality is poor",
      "big picture: we should focus on families",
      "I was wondering what picture style they like",
      "I want to know what image style they like",
      "Plan a photo shoot",
    ]) {
      expect(resolveIntent(said), said).toBe("unclear");
    }
    expect(resolveIntent("Did they want a banner last year?")).toBe("question");
    expect(resolveIntent("do we need a new photo for the menu?")).toBe("question");
    expect(resolveIntent("hello")).toBe("none");
  });

  it("tells a different picture from a change to this one", () => {
    expect(asksForNewImage("another image of the shop at night")).toBe(true);
    expect(asksForNewImage("make a poster for Friday")).toBe(true);
    expect(asksForNewImage("start over")).toBe(true);
    expect(asksForNewImage("اعمل صورة للمحل")).toBe(true);
    expect(asksForNewImage("make it warmer")).toBe(false);
    expect(asksForNewImage("the picture needs more light")).toBe(false);
    expect(asksForNewImage("this image is too dark")).toBe(false);
    expect(asksForNewImage("الصورة غامقة")).toBe(false);
  });
});

describe("a quick image", () => {
  it("refuses what the modest-visuals rule forbids, in English and Arabic", () => {
    expect(breaksModesty("a woman in a bikini on the beach")).toBe(true);
    expect(breaksModesty("a model with flowing hair")).toBe(true);
    expect(breaksModesty("girl in a short dress")).toBe(true);
    expect(breaksModesty("امرأة بدون حجاب")).toBe(true);
    for (const asked of [
      "a woman without a hijab drinking coffee",
      "without her hijab",
      "with no headscarf",
      "with her hair uncovered",
      "a girl showing her hair",
      "long blonde hair",
      "woman in shorts",
      "sleeveless dress",
      "mini dress",
      "short black dress",
      "low-cut top",
      "bathing suit",
      "bikinis",
      "remove her headscarf",
      "take off the hijab",
      "make the dress shorter",
      "show more skin",
      "بلا حجاب",
      "بدون الحجاب",
      "شعرها باين",
      "صورة بنت وشعرها مفرود",
      "فستان سهرة قصير",
      "بشورت",
      "ببيكيني",
      "والبيكيني",
    ]) {
      expect(breaksModesty(asked), asked).toBe(true);
    }
    expect(breaksModesty("a family at the dinner table")).toBe(false);
    expect(breaksModesty("a woman in a hijab pouring coffee")).toBe(false);
    expect(breaksModesty("a woman in a hijab that covers her hair")).toBe(false);
    expect(breaksModesty("غطي شعرها")).toBe(false);
    expect(breaksModesty("ستوري قصير عن الفستان")).toBe(false);
    expect(breaksModesty("مشاعرها وهي تفتح الهدية")).toBe(false);
    expect(breaksModesty("a short video about the dress collection")).toBe(false);
    expect(breaksModesty("revealing our new menu on a wooden table")).toBe(false);
    expect(breaksModesty("a clip for YouTube Shorts")).toBe(false);
  });

  it("always tells the model the modesty rule, and never names lettering or colour-only keywords", () => {
    const style = {
      ...defaultVisualStyle(),
      keywords: ["warm", "film grain", "blue and orange"],
      avoid: ["alcohol"],
    };
    const prompt = quickImagePrompt("A latte on a marble table", style);
    // The rule comes before the person's words, so nothing they wrote is read ahead of it.
    expect(prompt.startsWith(QUICK_IMAGE_MODESTY_RULE)).toBe(true);
    expect(prompt).toContain("\nA latte on a marble table\n");
    expect(prompt).toContain("Style: warm, film grain.");
    expect(prompt).toContain(QUICK_IMAGE_MODESTY_RULE);
    expect(prompt).not.toContain(NO_LETTERING);
    expect(prompt).not.toContain("blue and orange");
    const negative = quickImageNegativePrompt(style);
    expect(negative).toContain("women with uncovered hair");
    expect(negative).toContain("revealing clothing");
    expect(negative).toContain("alcohol");
  });

  it("orders a change to the picture itself, with nothing about the look it already has", () => {
    const prompt = quickImageEditPrompt("Remove the plant on the windowsill.\n", false);
    expect(prompt).toContain(
      "Make this change and nothing else: Remove the plant on the windowsill.",
    );
    expect(prompt).toContain("stays exactly as it is");
    expect(prompt).toContain(QUICK_IMAGE_MODESTY_RULE);
    expect(prompt).not.toContain("other attached images");
    expect(quickImageEditPrompt("Make the roll white.", true)).toContain("other attached images");
  });

  it("keeps every change in the description, in order", () => {
    const first = quickImageSubject("  A latte on a marble table ", null);
    const second = quickImageSubject("make it warmer", first);
    const third = quickImageSubject("add steam", second);
    expect(third).toBe(
      "A latte on a marble table\nThen changed: make it warmer\nThen changed: add steam",
    );
  });

  it("takes the shape from the words, and keeps the picture's own otherwise", () => {
    expect(aspectFromText("a picture of the shop")).toBe("1:1");
    expect(aspectFromText("a vertical picture of the shop")).toBe("9:16");
    expect(aspectFromText("for a story")).toBe("9:16");
    expect(aspectFromText("portrait, please")).toBe("4:5");
    expect(aspectFromText("make it warmer", "9:16")).toBe("9:16");
    expect(aspectFromText("make it square", "9:16")).toBe("1:1");
    expect(aspectFromText("صورة عمودية")).toBe("9:16");
  });

  it("names a conversation after its first line", () => {
    expect(conversationTitle("A latte on a marble table\nwith steam")).toBe(
      "A latte on a marble table",
    );
    expect(conversationTitle("   ")).toBe("New conversation");
    const long = conversationTitle("word ".repeat(40));
    expect(long.length).toBeLessThanOrEqual(QUICK_IMAGE_LIMITS.titleMaxChars);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("an answer about the client", () => {
  const input: AnswerInput = {
    question: "What is their tone?",
    thread: [],
    brand: {
      clientId: "c1",
      name: "Layla Bakery",
      timezone: "Africa/Cairo",
      brandVoice: "Warm and plain.",
      bannedWords: [],
      visualStyle: defaultVisualStyle(),
      platforms: ["INSTAGRAM"],
    },
  };

  it("accepts an answer that names where it comes from", () => {
    expect(validateAnswer({ reply: "Warm and plain.", basis: ["brand_voice"] }, input)).toEqual([]);
    expect(validateAnswer({ reply: "The profile doesn't say.", basis: [] }, input)).toEqual([]);
  });

  it("refuses an empty or overlong answer, and a source the client doesn't have", () => {
    expect(validateAnswer({ reply: " ", basis: [] }, input)).toHaveLength(1);
    expect(
      validateAnswer({ reply: "x".repeat(ANSWER_LIMITS.replyMaxChars + 1), basis: [] }, input),
    ).toHaveLength(1);
    // A part the profile doesn't hold can't be named as the source.
    expect(validateAnswer({ reply: "Avoid these.", basis: ["banned_words"] }, input)).toHaveLength(
      1,
    );
    const noPlatforms = { ...input, brand: { ...input.brand, platforms: [] } };
    expect(validateAnswer({ reply: "Instagram.", basis: ["platforms"] }, noPlatforms)).toHaveLength(
      1,
    );
    const issues = validateAnswer(
      { reply: "From what they told us.", basis: ["discovery", "skill_file", "discovery"] },
      input,
    );
    expect(issues.map((issue) => issue.path)).toEqual(["basis.0", "basis.1", "basis.2", "basis.2"]);
    const noVoice = { ...input, brand: { ...input.brand, brandVoice: "" } };
    expect(validateAnswer({ reply: "Warm.", basis: ["brand_voice"] }, noVoice)).toHaveLength(1);
  });
});
