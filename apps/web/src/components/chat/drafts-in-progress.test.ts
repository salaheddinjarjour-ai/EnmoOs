import type { ChatMessageDto, PostDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { draftsInProgress } from "./thread-model";

const post = (over: Partial<PostDto>): PostDto =>
  ({
    id: "p",
    ref: "p1",
    status: "VISUALIZING",
    copy: { caption: "Cold drinks are on." },
    ...over,
  }) as PostDto;

describe("draftsInProgress", () => {
  it("shows the words while the visuals are being made", () => {
    expect(draftsInProgress([post({})], [])).toEqual([
      { id: "p", ref: "p1", caption: "Cold drinks are on." },
    ]);
  });

  it("stays out of the way before the words exist, and once the card is up", () => {
    expect(draftsInProgress([post({ copy: null })], [])).toEqual([]);
    expect(draftsInProgress([post({ status: "PENDING_APPROVAL" })], [])).toEqual([]);
    const card = { kind: "POST_CARD", payload: { postIds: ["p"] } } as unknown as ChatMessageDto;
    expect(draftsInProgress([post({})], [card])).toEqual([]);
  });
});
