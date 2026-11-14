import type { ChatMessageDto, PostDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { DRAFT_STAGE_WORDS, draftStageOf, draftsInProgress } from "./thread-model";

const post = (over: Partial<PostDto>): PostDto =>
  ({
    id: "p",
    ref: "p1",
    status: "VISUALIZING",
    needsAttention: false,
    copy: { caption: "Cold drinks are on." },
    ...over,
  }) as PostDto;

describe("draftsInProgress", () => {
  it("shows the words while the visuals are being made", () => {
    expect(draftsInProgress([post({})], [])).toEqual([
      { id: "p", ref: "p1", caption: "Cold drinks are on.", stage: "visuals" },
    ]);
  });

  it("stays out of the way before the words exist, and once the card is up", () => {
    expect(draftsInProgress([post({ copy: null })], [])).toEqual([]);
    expect(draftsInProgress([post({ status: "PENDING_APPROVAL" })], [])).toEqual([]);
    const card = { kind: "POST_CARD", payload: { postIds: ["p"] } } as unknown as ChatMessageDto;
    expect(draftsInProgress([post({})], [card])).toEqual([]);
  });

  it("heads a draft with where it stands", () => {
    expect(draftStageOf(post({ status: "DRAFTING" }))).toBe("visuals");
    expect(draftStageOf(post({ status: "VISUALIZING" }))).toBe("visuals");
    expect(draftStageOf(post({ status: "ADAPTING" }))).toBe("finishing");
    expect(draftStageOf(post({ status: "QA" }))).toBe("finishing");
    expect(DRAFT_STAGE_WORDS.visuals).toBe("draft, the visuals are on the way");
    expect(DRAFT_STAGE_WORDS.finishing).toBe("draft, being finished");
  });

  it("never says the visuals are on the way for a post that stopped", () => {
    // On live, 13 Nov 2026: three shots rendered, the motion design stopped, and the card read
    // "p1 · draft, the visuals are on the way".
    const stopped = post({ status: "ADAPTING", needsAttention: true });
    expect(draftStageOf(stopped)).toBe("stopped");
    expect(draftStageOf(post({ status: "VISUALIZING", needsAttention: true }))).toBe("stopped");
    expect(draftsInProgress([stopped], [])).toEqual([
      { id: "p", ref: "p1", caption: "Cold drinks are on.", stage: "stopped" },
    ]);
    expect(DRAFT_STAGE_WORDS.stopped).toBe("draft, work on it has stopped and needs a person");
  });
});
