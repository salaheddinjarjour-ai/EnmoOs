import type { AgentTaskDto, PostDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  composeFeedback,
  downloadsOf,
  inferTarget,
  modeNotice,
  placeKey,
  placeLabel,
  placesOf,
  studioMode,
  takeAt,
  versionLog,
  workingLine,
  type PinnedNote,
} from "./studio-model";

const AT = "2027-02-01T10:00:00.000Z";

function task(overrides: Partial<AgentTaskDto>): AgentTaskDto {
  return {
    id: "t1",
    graphId: "g1",
    nodeKey: "n1",
    agent: "COPYWRITER",
    action: "write",
    postId: "p1",
    postRef: "p1",
    dependsOn: [],
    status: "SUCCEEDED",
    revision: 0,
    contractAttempts: 1,
    feedback: null,
    error: null,
    queuedAt: AT,
    startedAt: AT,
    finishedAt: "2027-02-01T10:05:00.000Z",
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

const pending = (canDecide: boolean): PostDto["currentApproval"] => ({
  id: "r1",
  round: 1,
  status: "PENDING",
  currentStep: 0,
  stepCount: 1,
  stepName: canDecide ? null : "Salah",
  canDecide,
});

function modePost(overrides: Partial<PostDto> = {}) {
  return {
    id: "p1",
    status: "PENDING_APPROVAL" as const,
    currentApproval: pending(true),
    failed: false,
    needsAttention: false,
    attentionReason: null,
    ...overrides,
  };
}

describe("places", () => {
  it("lists a reel's scenes, a carousel's slides or the one image, then the caption", () => {
    const scenes = {
      totalDurationSec: 5,
      hookTimestampSec: 1,
      hookText: "h",
      scenes: [0, 1, 2].map((index) => ({
        index,
        startSec: index,
        durationSec: 1,
        voiceover: "",
        overlayText: `s${index}`,
        visualNote: "",
      })),
    };
    expect(
      placesOf({ type: "REEL", copy: { script: scenes } as unknown as PostDto["copy"] }).map(
        placeKey,
      ),
    ).toEqual(["scene-0", "scene-1", "scene-2", "caption"]);
    const slides = [0, 1].map((index) => ({ index, headline: `h${index}`, body: "" }));
    expect(
      placesOf({ type: "CAROUSEL", copy: { slides } as unknown as PostDto["copy"] }).map(placeKey),
    ).toEqual(["slide-0", "slide-1", "caption"]);
    expect(placesOf({ type: "STATIC", copy: null }).map(placeKey)).toEqual(["image", "caption"]);
    expect(placeLabel({ kind: "scene", index: 1 })).toBe("Scene 2");
    expect(placeLabel({ kind: "slide", index: 0 })).toBe("Slide 1");
  });

  it("finds the take that fills a place", () => {
    const takes = [
      { id: "a", sceneIndex: 0, slideIndex: null },
      { id: "b", sceneIndex: 1, slideIndex: null },
    ];
    expect(takeAt(takes, { kind: "scene", index: 1 })?.id).toBe("b");
    expect(takeAt(takes, { kind: "image" })?.id).toBe("a");
    expect(takeAt(takes, { kind: "caption" })).toBeUndefined();
    expect(takeAt(takes, { kind: "slide", index: 0 })).toBeUndefined();
  });
});

describe("notes become one change request", () => {
  const notes: PinnedNote[] = [
    { id: "1", place: { kind: "scene", index: 1 }, text: "Slow the push-in." },
    { id: "2", place: { kind: "caption" }, text: "Shorter, and no exclamation marks" },
  ];

  it("puts each note on its place, then the words, as typed", () => {
    expect(composeFeedback(notes, "  And keep the ending.\n")).toBe(
      "Scene 2: Slow the push-in.\nCaption: Shorter, and no exclamation marks\n\n  And keep the ending.\n",
    );
    expect(composeFeedback([], "Just this")).toBe("Just this");
    expect(composeFeedback(notes, "   ")).toBe(
      "Scene 2: Slow the push-in.\nCaption: Shorter, and no exclamation marks",
    );
    expect(composeFeedback([], "")).toBe("");
  });

  it("sends visual notes to the Visual Director, caption notes to the Copywriter, mixed to both", () => {
    expect(inferTarget(notes)).toBe("BOTH");
    expect(inferTarget([notes[0]!])).toBe("VISUAL");
    expect(inferTarget([notes[1]!])).toBe("COPY");
    expect(inferTarget([{ id: "3", place: { kind: "image" }, text: "warmer" }])).toBe("VISUAL");
    expect(inferTarget([])).toBe("COPY");
    expect(inferTarget([], "BOTH")).toBe("BOTH");
  });
});

describe("what the post can take right now", () => {
  it("is review while a round the viewer may decide is open, waiting on someone else otherwise", () => {
    expect(studioMode(modePost(), [])).toEqual({ kind: "review" });
    expect(studioMode(modePost({ currentApproval: pending(false) }), [])).toEqual({
      kind: "waiting",
      on: "Salah",
    });
  });

  it("names the agent at work while the post is in production", () => {
    const tasks = [task({ agent: "VISUAL_DIRECTOR", action: "direct", status: "WAITING" })];
    expect(studioMode(modePost({ status: "VISUALIZING", currentApproval: null }), tasks)).toEqual({
      kind: "working",
      line: "Visual Director is rendering…",
    });
    expect(workingLine("p1", [])).toBe("The team is on it…");
    expect(workingLine("p9", tasks)).toBe("The team is on it…");
  });

  it("is approved, out or attention by the post's state", () => {
    expect(studioMode(modePost({ status: "APPROVED", currentApproval: null }), [])).toEqual({
      kind: "approved",
    });
    expect(studioMode(modePost({ status: "LIVE", currentApproval: null }), [])).toEqual({
      kind: "out",
      notPosted: false,
    });
    expect(
      studioMode(modePost({ needsAttention: true, attentionReason: "Render failed" }), []),
    ).toEqual({ kind: "attention", reason: "Render failed" });
  });

  it("says why the notes can't go, and nothing when they can", () => {
    expect(modeNotice({ kind: "review" }, true)).toBeNull();
    expect(modeNotice({ kind: "review" }, false)).toMatch(/made from a clip/);
    expect(modeNotice({ kind: "approved" }, true)).toMatch(/reopens the approval/);
    expect(modeNotice({ kind: "working", line: "Copywriter is writing…" }, true)).toMatch(
      /^Copywriter is writing… /,
    );
    expect(modeNotice({ kind: "out", notPosted: false }, true)).toMatch(/gone out/);
  });
});

describe("the version log", () => {
  it("lists finished tasks, each request once, approval and live, newest first", () => {
    const feedback = { verbatim: "Warmer light", source: "HUMAN" as const, decisionId: "d1" };
    const tasks = [
      task({ id: "t1", finishedAt: "2027-02-01T10:05:00.000Z" }),
      task({
        id: "t2",
        agent: "VISUAL_DIRECTOR",
        action: "direct",
        finishedAt: "2027-02-01T10:10:00.000Z",
      }),
      task({
        id: "t3",
        nodeKey: "n2.r1",
        agent: "VISUAL_DIRECTOR",
        action: "direct",
        revision: 1,
        feedback,
        createdAt: "2027-02-01T11:00:00.000Z",
        finishedAt: "2027-02-01T11:10:00.000Z",
      }),
      task({
        id: "t4",
        nodeKey: "n3.r1",
        agent: "ADAPTER",
        action: "adapt",
        revision: 1,
        feedback,
        createdAt: "2027-02-01T11:00:00.000Z",
        finishedAt: "2027-02-01T11:12:00.000Z",
      }),
      task({ id: "t5", postId: "p2", finishedAt: "2027-02-01T12:00:00.000Z" }),
      task({
        id: "t6",
        agent: "MANAGER",
        action: "qa",
        revision: 1,
        status: "ESCALATED",
        error: "kept failing QA",
        finishedAt: null,
        updatedAt: "2027-02-01T11:20:00.000Z",
      }),
    ];
    const log = versionLog(
      { id: "p1", approvedAt: "2027-02-01T11:30:00.000Z", liveAt: null },
      tasks,
    );
    expect(log.map((entry) => [entry.kind, entry.title])).toEqual([
      ["approved", "Approved"],
      ["stuck", "Manager needs a person (revision 1)"],
      ["done", "Adapter cut it for each platform (revision 1)"],
      ["done", "Visual Director directed the shots (revision 1)"],
      ["asked", "Changes requested"],
      ["done", "Visual Director directed the shots"],
      ["done", "Copywriter wrote the copy"],
    ]);
    expect(log.find((entry) => entry.kind === "asked")?.detail).toBe("Warmer light");
    expect(log.find((entry) => entry.kind === "stuck")?.detail).toBe("kept failing QA");
  });
});

describe("downloads", () => {
  it("offers each platform's video, poster and frames, then the shots, each URL once", () => {
    const post = {
      variants: [
        {
          platform: "INSTAGRAM",
          video: { url: "https://x/v.mp4", posterUrl: "https://x/v.jpg" },
          frames: [
            { status: "READY", url: "https://x/f1.jpg" },
            { status: "QUEUED", url: null },
          ],
        },
      ],
      currentAssets: [
        {
          id: "a",
          status: "READY",
          url: "https://x/s1.png",
          posterUrl: null,
          shotId: "s1",
          version: 2,
        },
        {
          id: "b",
          status: "READY",
          url: "https://x/v.mp4",
          posterUrl: null,
          shotId: "s2",
          version: 1,
        },
      ],
    } as unknown as Pick<PostDto, "variants" | "currentAssets">;
    expect(downloadsOf(post)).toEqual([
      { label: "Instagram video", url: "https://x/v.mp4" },
      { label: "Instagram poster", url: "https://x/v.jpg" },
      { label: "Instagram frame", url: "https://x/f1.jpg" },
      { label: "Shot s1 v2", url: "https://x/s1.png" },
    ]);
  });
});
