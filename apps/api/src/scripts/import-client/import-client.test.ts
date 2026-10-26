import { CopywriterOutput } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { editedCopyIssues } from "@enmo/agents";
import { importedPostCopy } from "./copy";
import { parseManifest } from "./manifest";
import { stableId } from "./media";

const post = {
  ref: "p-a",
  type: "REEL",
  platforms: ["INSTAGRAM", "FACEBOOK"],
  targetDate: "2026-10-13",
  caption: "First line of the caption.\n\nMore words.\nCall us on WhatsApp.",
  hashtags: "#one #two",
  media: [{ file: "a.mp4" }],
};

function manifestWith(overrides: Record<string, unknown> = {}, posts: unknown[] = [post]) {
  return JSON.stringify({
    version: 1,
    client: { slug: "demo", name: "Demo" },
    campaigns: [{ name: "Wave 1", status: "ACTIVE", posts }],
    ...overrides,
  });
}

describe("parseManifest", () => {
  it("accepts a manifest and normalises hashtags", () => {
    const manifest = parseManifest(manifestWith());
    expect(manifest.campaigns[0]?.posts[0]?.hashtags).toEqual(["#one", "#two"]);
    expect(manifest.uploads).toEqual([]);
  });

  it("refuses broken JSON, a wrong version and a bad slug", () => {
    expect(() => parseManifest("{")).toThrow(/not valid JSON/);
    expect(() => parseManifest(manifestWith({ version: 2 }))).toThrow(/invalid/);
    expect(() => parseManifest(manifestWith({ client: { slug: "Not A Slug" } }))).toThrow(/slug/);
  });

  it("refuses a campaign status the import doesn't use", () => {
    const text = JSON.stringify({
      version: 1,
      client: { slug: "demo", name: "Demo" },
      campaigns: [{ name: "x", status: "BRIEFING", posts: [] }],
    });
    expect(() => parseManifest(text)).toThrow(/status/);
  });

  it("refuses duplicate refs and the wrong number of files", () => {
    expect(() => parseManifest(manifestWith({}, [post, post]))).toThrow(/Duplicate post ref/);
    expect(() =>
      parseManifest(manifestWith({}, [{ ...post, media: [{ file: "a.mp4" }, { file: "b.mp4" }] }])),
    ).toThrow(/exactly one file/);
  });

  it("needs one slide text per carousel image", () => {
    const carousel = {
      ...post,
      type: "CAROUSEL",
      media: [{ file: "1.png" }, { file: "2.png" }, { file: "3.png" }],
      slides: [{ headline: "One" }],
    };
    expect(() => parseManifest(manifestWith({}, [carousel]))).toThrow(/one slide text per image/);
  });

  it("only allows footage-shelf upload kinds and known campaigns", () => {
    const bad = (upload: unknown) => manifestWith({ uploads: [upload] });
    expect(() => parseManifest(bad({ file: "a.pdf", kind: "FOOTAGE" }))).toThrow();
    expect(() => parseManifest(bad({ file: "a.pdf", campaign: "Nope" }))).toThrow(
      /No campaign named/,
    );
    expect(parseManifest(bad({ file: "a.pdf", campaign: "Wave 1" })).uploads[0]?.kind).toBe(
      "REFERENCE",
    );
  });

  it("gives the skill either a file or content", () => {
    expect(() => parseManifest(manifestWith({ client: { slug: "demo", skill: {} } }))).toThrow(
      /either `file` or `content`/,
    );
  });
});

describe("importedPostCopy", () => {
  const base = {
    platforms: ["INSTAGRAM", "FACEBOOK"] as const,
    caption: "First line of the caption.\n\nMore words.\nCall us on WhatsApp.",
    hashtags: ["#one", "#two"],
  };
  const context = (type: "REEL" | "STATIC" | "CAROUSEL" | "STORY") => ({
    ref: "p1",
    type,
    platforms: [...base.platforms],
    targetDate: "2026-10-13",
    angle: "",
    hook: null,
    pillar: null,
    targetHookSec: null,
    minHookSec: null,
    instructions: null,
  });

  it("builds a valid reel from a caption and the real length", () => {
    const copy = importedPostCopy({ ...base, type: "REEL", durationSec: 28.4 });
    expect(CopywriterOutput.parse(copy)).toEqual(copy);
    expect(copy.script?.totalDurationSec).toBe(28.4);
    expect(copy.script?.hookText).toBe("First line of the caption.");
    expect(copy.cta).toBe("Call us on WhatsApp.");
    expect(copy.platformCaptions.map((entry) => entry.platform)).toEqual(["INSTAGRAM", "FACEBOOK"]);
    expect(editedCopyIssues(copy, context("REEL"))).toEqual([]);
  });

  it("uses per-platform captions where given and the caption elsewhere", () => {
    const copy = importedPostCopy({
      ...base,
      type: "STATIC",
      platformCaptions: { FACEBOOK: "Facebook words" },
    });
    expect(copy.platformCaptions).toEqual([
      { platform: "INSTAGRAM", caption: base.caption },
      { platform: "FACEBOOK", caption: "Facebook words" },
    ]);
    expect(copy.onScreenText).toBe("First line of the caption.");
    expect(editedCopyIssues(copy, context("STATIC"))).toEqual([]);
  });

  it("numbers carousel slides and keeps the other bodies null", () => {
    const copy = importedPostCopy({
      ...base,
      type: "CAROUSEL",
      slides: [
        { headline: "A", body: "" },
        { headline: "B", body: "b" },
        { headline: "C", body: "" },
      ],
    });
    expect(copy.slides?.map((slide) => slide.index)).toEqual([0, 1, 2]);
    expect(copy.script).toBeNull();
    expect(copy.onScreenText).toBeNull();
    expect(editedCopyIssues(copy, context("CAROUSEL"))).toEqual([]);
  });

  it("needs a length for a video", () => {
    expect(() => importedPostCopy({ ...base, type: "REEL" })).toThrow(/length/);
  });
});

describe("stableId", () => {
  it("is the same for the same parts and fits an Id", () => {
    expect(stableId("post", "c1", "V1")).toBe(stableId("post", "c1", "V1"));
    expect(stableId("post", "c1", "V1")).not.toBe(stableId("post", "c1", "V2"));
    expect(stableId("a", "b").length).toBeLessThanOrEqual(64);
  });
});
