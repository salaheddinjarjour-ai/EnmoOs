import type { CampaignDto, ClipCandidateDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import {
  CLIP_POST_PROMISE,
  agentsCanRevise,
  bannedMatcher,
  canMakePost,
  canSubmit,
  captionProblem,
  defaultCampaignId,
  defaultCaption,
  defaultPlatforms,
  formProblems,
  platformChoices,
  postCampaigns,
  postFieldErrors,
  postHref,
  postLinkLabel,
  postStanding,
  postStandingLine,
} from "./clip-post-model";

const campaign = (
  id: string,
  over: { client?: string | null; status?: CampaignDto["status"]; createdAt?: string } = {},
): CampaignDto =>
  ({
    id,
    client: over.client === null ? null : { id: over.client ?? "c1", name: "Bayt" },
    name: `Campaign ${id}`,
    status: over.status ?? "PRODUCING",
    createdAt: over.createdAt ?? "2026-10-01T00:00:00.000Z",
  }) as CampaignDto;

const clip = (over: Partial<ClipCandidateDto> = {}) =>
  ({
    status: "READY",
    post: null,
    hook: "We tested it forty times",
    title: "Why the menu took a year",
    ...over,
  }) as ClipCandidateDto;

describe("what the dialog promises", () => {
  it("says the post goes through approval like any other", () => {
    expect(CLIP_POST_PROMISE).toBe(
      "It goes to Approvals like any other post. Nothing is published until it is approved and scheduled.",
    );
  });
});

describe("canMakePost", () => {
  it("is offered for a finished clip with no post yet, and only then", () => {
    expect(canMakePost(clip())).toBe(true);
    expect(
      canMakePost(clip({ post: { id: "p", ref: "p1", status: "LIVE", campaignId: "k" } })),
    ).toBe(false);
    for (const status of ["PROPOSED", "SELECTED", "RENDERING", "FAILED", "DISMISSED"] as const) {
      expect(canMakePost(clip({ status }))).toBe(false);
    }
  });
});

describe("agentsCanRevise", () => {
  it("is false for a post made from a clip: its caption is edited by hand", () => {
    expect(agentsCanRevise({ source: { kind: "clip", clipId: "k1" } })).toBe(false);
    expect(agentsCanRevise({})).toBe(true);
  });
});

describe("postCampaigns", () => {
  it("offers this client's campaigns that are in production, newest first", () => {
    const list = [
      campaign("a", { createdAt: "2026-09-01T00:00:00.000Z" }),
      campaign("b", { createdAt: "2026-10-05T00:00:00.000Z", status: "ACTIVE" }),
      campaign("c", { status: "PLANNING" }),
      campaign("d", { status: "BRIEFING" }),
      campaign("e", { status: "ARCHIVED" }),
      campaign("f", { status: "COMPLETED" }),
      campaign("g", { client: "someone-else" }),
      campaign("h", { client: null }),
    ];
    expect(postCampaigns(list, "c1").map((each) => each.id)).toEqual(["b", "a"]);
  });

  it("offers nothing when the client has none in production", () => {
    expect(postCampaigns([campaign("c", { status: "PLANNING" })], "c1")).toEqual([]);
  });
});

describe("defaultCampaignId", () => {
  const options = [{ id: "a" }, { id: "b" }];
  it("preselects the recording's own campaign", () => {
    expect(defaultCampaignId(options, "b")).toBe("b");
  });
  it("preselects the only one there is, and otherwise none", () => {
    expect(defaultCampaignId([{ id: "a" }], null)).toBe("a");
    expect(defaultCampaignId(options, null)).toBe("");
    expect(defaultCampaignId(options, "gone")).toBe("");
    expect(defaultCampaignId([], "a")).toBe("");
  });
});

describe("the caption", () => {
  it("starts as the clip's hook line, else its title", () => {
    expect(defaultCaption(clip())).toBe("We tested it forty times");
    expect(defaultCaption(clip({ hook: "  " }))).toBe("Why the menu took a year");
  });

  const matcher = bannedMatcher(["cheap"]);

  it("is fine when it has words, fits and uses no banned word", () => {
    expect(captionProblem("A year of testing.", matcher)).toBeNull();
  });

  it("says when it is empty or too long", () => {
    expect(captionProblem("   ", matcher)).toBe("Write a caption for the post.");
    expect(captionProblem("x".repeat(2205), matcher)).toBe(
      "The caption is 5 characters over the 2,200 a post allows.",
    );
  });

  it("names the banned words it uses", () => {
    expect(captionProblem("Our Cheap menu", matcher)).toBe("Banned word: “Cheap”");
  });
});

describe("platformChoices", () => {
  it("turns off a platform the clip's length doesn't fit, and ticks the rest", () => {
    const choices = platformChoices(["INSTAGRAM", "FACEBOOK", "TIKTOK"], 2);
    expect(choices.every((choice) => choice.problem !== null)).toBe(true);
    expect(defaultPlatforms(choices)).toEqual([]);

    const ok = platformChoices(["INSTAGRAM", "TIKTOK"], 27.4);
    expect(ok.map((choice) => choice.problem)).toEqual([null, null]);
    expect(defaultPlatforms(ok)).toEqual(["INSTAGRAM", "TIKTOK"]);
  });

  it("turns nothing off when the length isn't known", () => {
    expect(defaultPlatforms(platformChoices(["INSTAGRAM"], null))).toEqual(["INSTAGRAM"]);
  });
});

describe("formProblems and canSubmit", () => {
  const matcher = bannedMatcher([]);
  const values = { campaignId: "a", platforms: ["INSTAGRAM"] as const, caption: "Hello" };

  it("lets a complete form through", () => {
    const problems = formProblems(values, matcher, true);
    expect(problems).toEqual({ campaign: null, platforms: null, caption: null });
    expect(canSubmit(problems, true)).toBe(true);
  });

  it("asks for each thing that is missing", () => {
    const problems = formProblems({ campaignId: "", platforms: [], caption: " " }, matcher, true);
    expect(problems.campaign).toBe("Choose the campaign this post belongs to.");
    expect(problems.platforms).toBe("Choose at least one platform.");
    expect(problems.caption).toBe("Write a caption for the post.");
    expect(canSubmit(problems, true)).toBe(false);
  });

  it("can't be sent when the client has no campaign to put the post in", () => {
    const problems = formProblems({ ...values, campaignId: "" }, matcher, false);
    expect(problems.campaign).toBeNull();
    expect(canSubmit(problems, false)).toBe(false);
  });
});

describe("postFieldErrors", () => {
  const api = (status: number, code: ApiError["code"], message: string, details?: unknown) =>
    new ApiError(status, code, message, details);

  it("puts banned words under the caption", () => {
    const error = api(422, "UNPROCESSABLE", "The copy uses banned words", {
      bannedWords: [{ path: "caption", term: "cheap", match: "cheap", index: 4, length: 5 }],
    });
    expect(postFieldErrors(error)).toMatchObject({
      caption: "Banned word: “cheap”",
      general: null,
    });
  });

  it("puts a broken caption rule under the caption", () => {
    const error = api(422, "UNPROCESSABLE", "The copy doesn't fit this REEL post.", {
      issues: [{ path: "caption", message: "The caption is empty." }],
    });
    expect(postFieldErrors(error).caption).toBe("The caption is empty.");
  });

  it("puts a platform problem under the platforms and a campaign problem under the campaign", () => {
    expect(
      postFieldErrors(
        api(422, "UNPROCESSABLE", "TikTok isn't one of this client's platforms", {
          field: "platforms",
        }),
      ).platforms,
    ).toBe("TikTok isn't one of this client's platforms");
    expect(
      postFieldErrors(
        api(409, "CONFLICT", "This campaign has no approved plan yet", { field: "campaignId" }),
      ).campaign,
    ).toBe("This campaign has no approved plan yet");
    expect(postFieldErrors(api(404, "NOT_FOUND", "Campaign not found")).campaign).toMatch(
      /isn't available any more/,
    );
  });

  it("says plainly that the clip already has a post", () => {
    const error = api(409, "CONFLICT", "This clip already has a post", { postId: "p1", ref: "p3" });
    expect(postFieldErrors(error).general).toBe("This clip already has a post.");
  });

  it("keeps anything else as a general message, in plain words", () => {
    expect(
      postFieldErrors(
        api(409, "CONFLICT", "Render the clip first: only a finished clip can become a post"),
      ).general,
    ).toBe("Render the clip first: only a finished clip can become a post");
    expect(postFieldErrors(new Error("boom")).general).toBe("Something went wrong. Try again.");
    expect(postFieldErrors(api(500, "INTERNAL", "x")).general).toBe(
      "Something went wrong. Try again.",
    );
  });
});

describe("how a clip's card words its post", () => {
  it("says where it stands", () => {
    expect(postStandingLine("PENDING_APPROVAL")).toBe("Post: waiting for approval");
    expect(postStandingLine("SCHEDULED")).toBe("Post: scheduled");
    expect(postStandingLine("LIVE")).toBe("Post: published");
    expect(postStandingLine("SCORED")).toBe("Post: published");
    expect(postStandingLine("APPROVED")).toBe("Post: approved, not scheduled yet");
    expect(postStandingLine("PUBLISHING")).toBe("Post: publishing now");
    expect(postStandingLine("CHANGES_REQUESTED")).toBe("Post: changes requested");
    expect(postStandingLine("FAILED")).toBe("Post: failed to publish");
  });

  it("marks only a published post as a success, and a failed one as a problem", () => {
    expect(postStanding("LIVE").tone).toBe("positive");
    expect(postStanding("FAILED").tone).toBe("negative");
    expect(postStanding("PENDING_APPROVAL").tone).toBe("warning");
  });

  it("links to Approvals while it waits there, else to its campaign", () => {
    const waiting = { status: "PENDING_APPROVAL", campaignId: "k 1", ref: "p3" } as const;
    expect(postHref(waiting, "c1")).toBe("/approvals?clientId=c1&campaignId=k+1");
    expect(postLinkLabel(waiting)).toBe("Open p3 in Approvals");
    const done = { status: "SCHEDULED", campaignId: "k1", ref: "p3" } as const;
    expect(postHref(done, "c1")).toBe("/brief/k1");
    expect(postLinkLabel(done)).toBe("Open p3");
  });
});
