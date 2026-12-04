import type { ChatMessageDto, ConversationDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  activeTarget,
  answerSource,
  awaitedSince,
  canRequestChange,
  chosenClientId,
  composerPlaceholder,
  conversationHeading,
  conversationHref,
  conversationTag,
  intentFromStart,
  isLogoRequest,
  isOpenConversation,
  labPicturesHref,
  newConversationHref,
  newestVersions,
  openConversation,
  pictureAlt,
  pictureAspect,
  pictureFileName,
  quickMessageBody,
  REPLY_WINDOW_MS,
  replyDeadline,
  replyState,
  startBody,
  START_TEXT,
  STARTERS,
  starterLine,
} from "./conversation-model";

function conversation(
  threadId: string,
  campaign: ConversationDto["campaign"] = null,
): Pick<ConversationDto, "threadId" | "campaign"> {
  return { threadId, campaign };
}

const quick = conversation("th quick");
const planned = conversation("th-campaign", { id: "cm 1", name: "Eid", status: "PRODUCING" });

describe("a quick conversation's heading", () => {
  it("is the whole first line the title was cut from", () => {
    const said =
      "Make a picture of an iced coffee on a wooden table by the window\nWarm light, please";
    expect(
      conversationHeading("Make a picture of an iced coffee on a wooden table by the w…", said),
    ).toBe("Make a picture of an iced coffee on a wooden table by the window");
    // A title that wasn't cut, or one that isn't the message's, stays as it is.
    expect(conversationHeading("Iced coffee", said)).toBe("Iced coffee");
    expect(conversationHeading("Something else…", said)).toBe("Something else…");
    expect(conversationHeading("Make a picture…", null)).toBe("Make a picture…");
  });
});

describe("where a conversation opens", () => {
  it("opens a campaign on the campaign's page and a quick one by its thread", () => {
    expect(conversationHref(planned)).toBe("/brief/cm%201");
    expect(conversationHref(quick)).toBe("/brief/c/th%20quick");
  });

  it("starts a new one for the client, keeping a starter the address chose", () => {
    expect(newConversationHref("cl1")).toBe("/brief?client=cl1");
    expect(newConversationHref(null)).toBe("/brief");
    expect(newConversationHref("cl1", "campaign")).toBe("/brief?start=campaign&client=cl1");
    expect(newConversationHref(undefined, "campaign")).toBe("/brief?start=campaign");
  });
});

describe("openConversation", () => {
  it("reads a quick conversation or a campaign from the address", () => {
    expect(openConversation("/brief/c/th%20quick")).toEqual({
      kind: "quick",
      threadId: "th quick",
    });
    expect(openConversation("/brief/cm%201")).toEqual({ kind: "campaign", campaignId: "cm 1" });
    expect(openConversation("/brief")).toBeNull();
    expect(openConversation("/briefing/x")).toBeNull();
    expect(openConversation("/lab")).toBeNull();
  });

  it("takes a badly encoded address at its word instead of throwing", () => {
    expect(openConversation("/brief/c/%E0%A4%A")).toEqual({ kind: "quick", threadId: "%E0%A4%A" });
  });

  it("marks only the conversation the address is on", () => {
    const onQuick = openConversation("/brief/c/th%20quick");
    const onCampaign = openConversation("/brief/cm%201");
    expect(isOpenConversation(quick, onQuick)).toBe(true);
    expect(isOpenConversation(planned, onQuick)).toBe(false);
    expect(isOpenConversation(planned, onCampaign)).toBe(true);
    expect(isOpenConversation(quick, onCampaign)).toBe(false);
    expect(isOpenConversation(quick, null)).toBe(false);
    // A quick conversation whose thread id equals a campaign's id is still not that campaign.
    expect(isOpenConversation(conversation("cm 1"), onCampaign)).toBe(false);
  });
});

describe("conversationTag", () => {
  it("says a campaign's status in plain words, and Quick for a quick conversation", () => {
    expect(conversationTag(planned)).toBe("In production");
    expect(conversationTag({ campaign: { id: "c", name: "n", status: "BRIEFING" } })).toBe(
      "Briefing",
    );
    expect(conversationTag(quick)).toBe("Quick");
  });
});

describe("chosenClientId", () => {
  const clients = [{ id: "a" }, { id: "b" }];

  it("uses the client the address names when it is an active one", () => {
    expect(chosenClientId("b", clients)).toBe("b");
  });

  it("chooses nobody when several clients exist and none is named", () => {
    expect(chosenClientId(null, clients)).toBeNull();
    expect(chosenClientId("archived", clients)).toBeNull();
    expect(chosenClientId(null, [])).toBeNull();
  });

  it("uses the only client without being told", () => {
    expect(chosenClientId(null, [{ id: "a" }])).toBe("a");
    expect(chosenClientId("archived", [{ id: "a" }])).toBe("a");
  });

  it("takes the address at its word while the clients load", () => {
    expect(chosenClientId("b", undefined)).toBe("b");
    expect(chosenClientId(undefined, undefined)).toBeNull();
  });
});

describe("the starters", () => {
  it("offers an image, a campaign and a question, each with what it means", () => {
    expect(STARTERS.map((starter) => [starter.label, starter.note])).toEqual([
      ["Make an image", "Starts right away"],
      ["Plan a campaign", "A plan comes first, and you approve every post"],
      ["Ask about this client", "Answers say where they come from"],
    ]);
  });

  it("chooses the starter the address names, and none for anything else", () => {
    expect(intentFromStart("campaign")).toBe("campaign");
    expect(intentFromStart("image")).toBe("image");
    expect(intentFromStart("video")).toBeNull();
    expect(intentFromStart(undefined)).toBeNull();
    expect(START_TEXT.campaign).toBe("Plan a campaign about ");
    expect(START_TEXT.image).toBeUndefined();
  });

  it("says what the next message will do, in words without jargon", () => {
    for (const intent of ["image", "campaign", "question", null] as const) {
      const said = `${starterLine(intent)} ${composerPlaceholder(intent, "Layla Bakery")}`;
      expect(said).not.toMatch(/\b(intent|thread|payload)\b/i);
    }
    expect(starterLine("image")).toContain("right away");
    expect(starterLine("campaign")).toContain("a plan comes first");
    expect(starterLine(null)).toContain("your words decide");
    expect(composerPlaceholder("question", "Layla Bakery")).toContain("Layla Bakery");
  });
});

describe("what the composer sends", () => {
  it("starts a conversation with the words as typed, and the starter only when one was chosen", () => {
    expect(startBody("cl1", "  Ramadan offer ", null)).toEqual({
      clientId: "cl1",
      message: "  Ramadan offer ",
    });
    expect(startBody("cl1", "Ramadan offer", "campaign")).toEqual({
      clientId: "cl1",
      message: "Ramadan offer",
      intent: "campaign",
    });
  });

  it("sends a plain message, or a change to exactly the picture that was chosen", () => {
    expect(quickMessageBody("make it warmer", null)).toEqual({ content: "make it warmer" });
    expect(quickMessageBody("make it warmer", { assetId: "a2", version: 2 })).toEqual({
      content: "make it warmer",
      assetId: "a2",
    });
  });

  it("sends a logo asked for in plain words to Logo ideas, unless a starter was chosen", () => {
    expect(isLogoRequest("I need a logo for my bakery", null)).toBe(true);
    expect(isLogoRequest("I need a logo for my bakery", "image")).toBe(false);
    expect(isLogoRequest("Make a picture of a latte on a marble table", null)).toBe(false);
  });
});

describe("which picture a change can be asked of", () => {
  const pictures = [
    { id: "a1", status: "READY", isCurrent: false },
    { id: "a2", status: "READY", isCurrent: true },
    { id: "b1", status: "READY", isCurrent: true },
    { id: "c1", status: "FAILED", isCurrent: true },
  ] as const;
  const newest = newestVersions(pictures);

  it("is the finished, newest version of each picture", () => {
    expect([...newest]).toEqual(["a2", "b1"]);
  });

  it("offers a change on those only, and never on a picture still being made", () => {
    expect(canRequestChange({ state: "ready", assetId: "a2" }, newest)).toBe(true);
    expect(canRequestChange({ state: "ready", assetId: "b1" }, newest)).toBe(true);
    expect(canRequestChange({ state: "ready", assetId: "a1" }, newest)).toBe(false);
    expect(canRequestChange({ state: "making", assetId: null }, newest)).toBe(false);
    expect(canRequestChange({ state: "failed", assetId: null }, newest)).toBe(false);
    // Before the list of pictures has loaded, nothing is offered.
    expect(canRequestChange({ state: "ready", assetId: "a2" }, new Set())).toBe(false);
  });

  it("lets go of the chosen picture once a newer version of it exists", () => {
    const target = { assetId: "a2", version: 2 };
    expect(activeTarget(target, newest)).toBe(target);
    expect(
      activeTarget(target, newestVersions([{ id: "a3", status: "READY", isCurrent: true }])),
    ).toBeNull();
    expect(activeTarget(null, newest)).toBeNull();
  });
});

describe("a picture's words", () => {
  it("names the version, in the alt text and the file name", () => {
    expect(pictureAlt(2)).toBe("Picture, version 2");
    expect(pictureFileName(2)).toBe("picture-v2");
  });

  it("holds the picture's shape before the file arrives", () => {
    expect(pictureAspect("1:1")).toBe("1080 / 1080");
    expect(pictureAspect("9:16")).toBe("1080 / 1920");
    expect(pictureAspect("4:5")).toBe("1080 / 1350");
  });

  it("opens EnmoLab for the client at the conversation pictures, on the picture when known", () => {
    expect(labPicturesHref("cl1", "a2")).toBe("/lab?client=cl1#picture-a2");
    expect(labPicturesHref("cl1")).toBe("/lab?client=cl1#from-conversations");
    expect(labPicturesHref(null, null)).toBe("/lab#from-conversations");
  });
});

describe("answerSource", () => {
  it("names the parts of the profile an answer rests on", () => {
    expect(answerSource(["brand_voice", "discovery"])).toBe("From: Brand voice, Discovery answers");
    expect(answerSource(["general"])).toBe("From: General knowledge, not this client's profile");
  });

  it("says so when the answer is not from the profile", () => {
    expect(answerSource([])).toBe("Not from this client's profile");
  });
});

describe("waiting for an answer", () => {
  const at = "2027-02-01T10:00:00.000Z";
  const sent = new Date(at).getTime();
  const later = "2027-02-01T10:00:30.000Z";
  let next = 0;

  function said(content: string, id = `u${(next += 1)}`): ChatMessageDto {
    return {
      id,
      threadId: "t1",
      role: "USER",
      agent: null,
      author: { id: "p1", name: "Layla" },
      content,
      createdAt: at,
      updatedAt: at,
      kind: "TEXT",
      payload: null,
    };
  }

  function manager(
    kind: "TEXT" | "ANSWER" | "IMAGE" | "INTENT" | "MOVED",
    payload: unknown = null,
    updatedAt = at,
  ): ChatMessageDto {
    return {
      id: `m${(next += 1)}`,
      threadId: "t1",
      role: "AGENT",
      agent: "MANAGER",
      author: null,
      content: "…",
      createdAt: at,
      updatedAt,
      kind,
      payload,
    } as ChatMessageDto;
  }

  const picture = (state: "making" | "ready") =>
    manager("IMAGE", {
      requestId: "r1",
      state,
      assetId: state === "ready" ? "a1" : null,
      version: 1,
      url: state === "ready" ? "https://files.example/a1.png" : null,
      aspectRatio: "1:1",
      standIn: true,
      change: false,
      error: null,
    });

  it("waits for the answer to a question, for two minutes, then says none came", () => {
    const thread = [said("What is their tone of voice?")];
    expect(replyState(thread, false, sent + 1_000)).toBe("waiting");
    expect(replyState(thread, false, sent + REPLY_WINDOW_MS - 1)).toBe("waiting");
    expect(replyState(thread, false, sent + REPLY_WINDOW_MS)).toBe("late");
    expect(replyDeadline(thread)).toBe(sent + 2 * 60_000);
  });

  it("waits for nothing after a thank-you or an OK: those get no reply at all", () => {
    const before = [said("Make a picture of a latte on a marble table"), picture("ready")];
    for (const words of ["thanks!", "perfect", "ok", "never mind"]) {
      expect(replyState([...before, said(words)], false, sent + 1_000)).toBeNull();
      expect(replyDeadline([...before, said(words)])).toBeNull();
    }
  });

  it("waits for nothing after a request for a picture, a change, or unclear words", () => {
    expect(awaitedSince([said("Make a picture of a latte on a marble table")])).toBeNull();
    expect(
      awaitedSince([said("A photo of the shop front"), picture("ready"), said("make it warmer")]),
    ).toBeNull();
    expect(awaitedSince([said("Ramadan offer")])).toBeNull();
    expect(awaitedSince([])).toBeNull();
  });

  it("goes by what the API read a message as, whatever its words look like", () => {
    const read = (content: string, readAs: "question" | "image" | "none") =>
      ({ ...said(content), payload: { readAs } }) as ChatMessageDto;
    expect(awaitedSince([read("شو ألوانهم", "question")])).toBe(sent);
    expect(awaitedSince([read("What about a picture of the shop?", "image")])).toBeNull();
    expect(awaitedSince([read("يعطيك العافية", "none")])).toBeNull();
  });

  it("stops waiting once the Manager has answered, or said why it couldn't", () => {
    const question = said("What is their tone of voice?", "q1");
    expect(
      awaitedSince([question, manager("ANSWER", { basis: ["brand_voice"], questionId: "q1" })]),
    ).toBeNull();
    expect(awaitedSince([question, manager("TEXT")])).toBeNull();
    // An earlier question that was answered doesn't wait again behind a later remark.
    expect(
      awaitedSince([question, manager("ANSWER", { basis: [], questionId: "q1" }), said("thanks!")]),
    ).toBeNull();
  });

  it("waits for a first message sent as a question by choice, whatever its words", () => {
    const thread = [said("their tone of voice")];
    expect(awaitedSince(thread)).toBeNull();
    expect(awaitedSince(thread, true)).toBe(sent);
    // Only the first message was sent that way: a later remark is judged by its words.
    expect(
      awaitedSince(
        [...thread, manager("ANSWER", { basis: [], questionId: "x" }), said("their colours")],
        true,
      ),
    ).toBeNull();
  });

  it("waits from the moment the one question was answered with Just answer me", () => {
    const words = said("Ramadan offer", "u-offer");
    const ask = (chosen: "question" | "image" | "campaign" | null) =>
      manager(
        "INTENT",
        { messageId: "u-offer", options: ["image", "campaign", "question"], chosen },
        later,
      );
    expect(awaitedSince([words, ask(null)])).toBeNull();
    expect(awaitedSince([words, ask("question")])).toBe(new Date(later).getTime());
    expect(awaitedSince([words, ask("image"), picture("making")])).toBeNull();
    expect(awaitedSince([words, ask("image")])).toBeNull();
    expect(
      awaitedSince([
        words,
        ask("question"),
        manager("ANSWER", { basis: [], questionId: "u-offer" }),
      ]),
    ).toBeNull();
  });
});
