import {
  AssetParams,
  type AssetDetailDto,
  type AssetDto,
  type DesignArtifactDto,
  type DesignFileDto,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { API_URL } from "@/lib/api";
import {
  applyOutcome,
  applyPreview,
  artifactPreview,
  artifactStatusLine,
  BRING_IN_NOTE,
  draftActions,
  draftDownloadUrl,
  fileAction,
  fileChip,
  fileSize,
  folderOf,
  inUseLabel,
  kindLabel,
  lengthLabel,
  newPreview,
  nextVersionOf,
  pixelSize,
  setAsideNote,
  shortFingerprint,
  targetLabel,
  targetBlock,
  targetNote,
  targetsOf,
  usedAs,
} from "./design-sync-model";

const AT = "2026-11-09T10:00:00.000Z";
const DIGEST = "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b";

/** A post's shot as the Visual Director planned it, at the 9:16 master. */
const SHOT = {
  shotId: "s1",
  sceneIndex: null,
  slideIndex: 0,
  kind: "IMAGE",
  aspectRatio: "9:16",
  durationSec: null,
  prompt: "An iced latte",
  negativePrompt: "",
  cameraNote: "",
  seed: null,
} as const;

function file(overrides: Partial<DesignFileDto> = {}): DesignFileDto {
  return {
    path: "social/promo.png",
    name: "promo.png",
    kind: "IMAGE",
    bytes: 2048,
    modifiedAt: AT,
    blocked: null,
    broughtIn: null,
    ...overrides,
  };
}

function artifact(overrides: Partial<DesignArtifactDto> = {}): DesignArtifactDto {
  return {
    id: "da1",
    clientId: "cl1",
    path: "social/promo.png",
    name: "promo.png",
    kind: "IMAGE",
    status: "STAGED",
    mimeType: "image/png",
    bytes: 2048,
    digest: DIGEST,
    width: 1080,
    height: 1920,
    durationSec: null,
    modifiedAt: AT,
    error: null,
    fileUrl: "/v1/design/artifacts/da1/file",
    asset: null,
    createdBy: { id: "u1", name: "Mona" },
    createdAt: AT,
    appliedBy: null,
    appliedAt: null,
    ...overrides,
  };
}

function asset(overrides: Partial<AssetDto> = {}): AssetDto {
  return {
    id: "a1",
    client: { id: "cl1", name: "Bayt Coffee" },
    campaign: { id: "c1", name: "Spring" },
    post: { id: "post1", ref: "p2", type: "STATIC" },
    threadId: null,
    variantId: null,
    position: null,
    role: "SHOT",
    kind: "IMAGE",
    status: "READY",
    version: 3,
    isCurrent: true,
    parentAssetId: null,
    rootAssetId: "a1",
    provider: "mock",
    providerModel: null,
    prompt: "An iced latte",
    negativePrompt: null,
    params: AssetParams.parse({ origin: "direct" }),
    shotId: "s1",
    sceneIndex: null,
    slideIndex: 0,
    aspectRatio: "9:16",
    url: "http://localhost:4000/files/a1.png",
    posterUrl: null,
    mimeType: "image/png",
    width: 1080,
    height: 1920,
    durationSec: null,
    bytes: 1000,
    review: null,
    regenCount: 0,
    createdBy: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

const applied = (over: Partial<NonNullable<DesignArtifactDto["asset"]>> = {}) =>
  artifact({
    status: "APPLIED",
    fileUrl: null,
    asset: {
      id: "a9",
      rootAssetId: "a1",
      version: 3,
      isCurrent: true,
      post: { id: "post1", ref: "p2", type: "STATIC" },
      threadId: null,
      url: "http://localhost:4000/files/a9.png",
      ...over,
    },
  });

describe("sizes, fingerprints and places", () => {
  it("says a file's size the way a person reads it", () => {
    expect(fileSize(0)).toBe("0 B");
    expect(fileSize(512)).toBe("512 B");
    expect(fileSize(1024)).toBe("1 KB");
    expect(fileSize(2150)).toBe("2.1 KB");
    expect(fileSize(48_000)).toBe("47 KB");
    expect(fileSize(3_500_000)).toBe("3.3 MB");
    expect(fileSize(100 * 1024 * 1024)).toBe("100 MB");
  });

  it("shortens the fingerprint to sha256 and twelve characters", () => {
    expect(shortFingerprint(DIGEST)).toBe("sha256 1a2b3c4d5e6f…");
    expect(shortFingerprint(null)).toBeNull();
  });

  it("says pixels, length and folder only when they are known", () => {
    expect(pixelSize(1080, 1920)).toBe("1080×1920");
    expect(pixelSize(null, 1920)).toBeNull();
    expect(lengthLabel(1)).toBe("1 s");
    expect(lengthLabel(4.54)).toBe("4.5 s");
    expect(lengthLabel(72)).toBe("1 min 12 s");
    expect(lengthLabel(null)).toBeNull();
    expect(folderOf("brand/social/promo.png")).toBe("brand/social");
    expect(folderOf("promo.png")).toBeNull();
    expect(kindLabel("VIDEO")).toBe("Video");
  });

  it("says once that a copy is the file as it is now", () => {
    expect(BRING_IN_NOTE).toMatch(/copies it exactly as it is now/);
    expect(BRING_IN_NOTE).toMatch(/Later changes in OpenDesign don't change ENMO's copy/);
  });
});

describe("the file list", () => {
  it("offers Bring in for a new file, with no chip", () => {
    expect(fileChip(file())).toBeNull();
    expect(fileAction(file())).toBe("Bring in");
  });

  it("marks a file ENMO holds as in EnmoLab, and offers it again", () => {
    const held = file({
      broughtIn: { artifactId: "da1", status: "STAGED", changedSince: false },
    });
    expect(fileChip(held)).toEqual({ tone: "positive", label: "In EnmoLab" });
    expect(fileAction(held)).toBe("Bring in again");
    const used = file({ broughtIn: { artifactId: "da1", status: "APPLIED", changedSince: false } });
    expect(fileChip(used)?.label).toBe("In EnmoLab");
  });

  it("says when OpenDesign changed the file since it was brought in", () => {
    const changed = file({
      broughtIn: { artifactId: "da1", status: "APPLIED", changedSince: true },
    });
    expect(fileChip(changed)).toEqual({
      tone: "warning",
      label: "Changed in Design since it was brought in",
    });
    expect(fileAction(changed)).toBe("Bring in again");
  });

  it("has no button for a file that can't come in, or while a copy is being made", () => {
    const empty = file({ blocked: "It's empty." });
    expect(fileAction(empty)).toBeNull();
    expect(fileChip(empty)).toBeNull();
    const busy = file({
      broughtIn: { artifactId: "da1", status: "IMPORTING", changedSince: false },
    });
    expect(fileAction(busy)).toBeNull();
    expect(fileChip(busy)?.label).toBe("Being brought in");
  });
});

describe("a draft's state", () => {
  it("calls a draft a draft, never approved", () => {
    expect(artifactStatusLine(artifact())).toBe("Draft · not used yet");
    expect(artifactStatusLine(artifact({ kind: "FILE" }))).toBe("Design file · download only");
    expect(artifactStatusLine(artifact())).not.toMatch(/approv/i);
  });

  it("says where a draft in use went", () => {
    expect(artifactStatusLine(applied())).toBe("In use · v3 of p2's shot");
    expect(artifactStatusLine(applied({ post: null, version: 1 }))).toBe(
      "In use · v1, a new picture",
    );
    expect(artifactStatusLine({ ...applied({ post: null, version: 1 }), kind: "VIDEO" })).toBe(
      "In use · v1, a new video",
    );
    expect(usedAs(applied({ post: null, version: 2 }))).toBe("v2 of a picture");
    expect(usedAs(applied({ post: null, threadId: "t1", version: 2 }))).toBe(
      "v2 of a conversation picture",
    );
    expect(
      applyOutcome({
        artifact: applied({ post: null, threadId: "t1", version: 3 }),
        approval: "none",
      }).title,
    ).toBe("Now v3 of the conversation picture");
    expect(artifactStatusLine(applied({ isCurrent: false }))).toBe(
      "In use · v3 of p2's shot · replaced since",
    );
    expect(inUseLabel(applied())).toBe("In use as v3");
    expect(inUseLabel(artifact())).toBeNull();
  });

  it("shows a failed import's reason, and a set-aside draft as set aside", () => {
    expect(
      artifactStatusLine(
        artifact({ status: "FAILED", error: "Bringing it in stopped before it finished." }),
      ),
    ).toBe("Bringing it in stopped before it finished.");
    expect(artifactStatusLine(artifact({ status: "DISCARDED" }))).toBe("Set aside");
    expect(artifactStatusLine(artifact({ status: "IMPORTING" }))).toBe("Being brought in…");
  });

  it("previews the private copy while a draft, the asset's file once in use", () => {
    expect(artifactPreview(artifact())).toEqual({
      mode: "image",
      src: `${API_URL}/v1/design/artifacts/da1/file`,
    });
    expect(artifactPreview(artifact({ kind: "VIDEO" }))).toMatchObject({ mode: "video" });
    expect(artifactPreview(applied())).toEqual({
      mode: "image",
      src: "http://localhost:4000/files/a9.png",
    });
    expect(artifactPreview(artifact({ kind: "FILE" }))).toEqual({ mode: "file" });
    expect(artifactPreview(artifact({ status: "FAILED", fileUrl: null }))).toEqual({
      mode: "none",
    });
    expect(draftDownloadUrl(artifact())).toBe(`${API_URL}/v1/design/artifacts/da1/file?download=1`);
    expect(draftDownloadUrl(applied())).toBeNull();
  });

  it("offers what each state allows", () => {
    expect(draftActions(artifact())).toEqual({
      useNew: "Use as a new picture",
      useVersion: true,
      download: true,
      setAside: true,
      openAsset: null,
    });
    expect(draftActions(artifact({ kind: "VIDEO" })).useNew).toBe("Use as a new video");
    // A Design file is downloaded or set aside, never used as an asset.
    expect(draftActions(artifact({ kind: "FILE" }))).toEqual({
      useNew: null,
      useVersion: false,
      download: true,
      setAside: true,
      openAsset: null,
    });
    expect(draftActions(applied())).toEqual({
      useNew: null,
      useVersion: false,
      download: false,
      setAside: false,
      openAsset: { id: "a9", label: "Open v3" },
    });
    expect(draftActions(artifact({ status: "FAILED", fileUrl: null })).setAside).toBe(true);
    expect(draftActions(artifact({ status: "IMPORTING" })).setAside).toBe(false);
  });

  it("says what setting aside removes and what it leaves", () => {
    expect(setAsideNote("promo.png")).toBe(
      "ENMO's copy of promo.png is removed. The file in OpenDesign stays as it is.",
    );
  });
});

describe("choosing what it replaces", () => {
  it("names a post's shot by post, place and version, a picture by where it came from", () => {
    expect(targetLabel(asset())).toBe("p2 · Slide 1 · v3");
    expect(targetLabel(asset({ slideIndex: null, sceneIndex: 1 }))).toBe("p2 · Scene 2 · v3");
    expect(targetLabel(asset({ slideIndex: null }))).toBe("p2 · s1 · v3");
    const picture = asset({ role: "STANDALONE", post: null, campaign: null, version: 2 });
    expect(targetLabel({ ...picture, threadId: "t1" })).toBe("Conversation picture v2");
    expect(targetLabel(picture)).toBe("Picture from Design v2");
    expect(targetNote(asset())).toBe("Spring · 9:16");
    expect(targetNote(picture)).toBe("On no post · 9:16");
  });

  it("lists only current, finished versions of the same kind", () => {
    const list = [
      asset({ id: "ok" }),
      asset({ id: "old", isCurrent: false }),
      asset({ id: "busy", status: "RENDERING" }),
      asset({ id: "video", kind: "VIDEO" }),
      asset({ id: "frame", role: "VARIANT_FRAME" }),
      asset({ id: "picture", role: "STANDALONE", post: null }),
    ];
    expect(targetsOf(list, "IMAGE").map((item) => item.id)).toEqual(["ok", "picture"]);
    expect(targetsOf(list, "VIDEO").map((item) => item.id)).toEqual(["video"]);
  });

  it("counts the next version from the newest of the lineage", () => {
    const detail = {
      lineage: {
        rootAssetId: "a1",
        currentAssetId: "a3",
        versions: [asset({ version: 1 }), asset({ version: 3 }), asset({ version: 4 })],
      },
    } satisfies Pick<AssetDetailDto, "lineage">;
    expect(nextVersionOf(detail)).toBe(5);
    expect(nextVersionOf(undefined)).toBeNull();
  });

  it("offers a shot only where the server would take the design", () => {
    const shot = asset({ params: AssetParams.parse({ origin: "direct", shot: SHOT }) });
    const portrait = { width: 1080, height: 1920 };
    expect(targetBlock(portrait, shot, "PENDING_APPROVAL")).toBeNull();
    // The server's 1% rule: 1088×1920 still fits a 9:16 shot.
    expect(targetBlock({ width: 1088, height: 1920 }, shot, "PENDING_APPROVAL")).toBeNull();
    expect(targetBlock({ width: 1080, height: 1080 }, shot, "PENDING_APPROVAL")).toBe(
      "Made at 1080×1080; this shot is 9:16",
    );
    expect(targetBlock(portrait, shot, "LIVE")).toBe(
      "p2 is published, so its visuals can't change any more",
    );
    expect(targetBlock(portrait, shot, "PUBLISHING")).toBe(
      "p2 is being published, so its visuals can't change any more",
    );
    // Unknown sizes and shapes are the server's to judge; a picture on no post has no shape to keep.
    expect(targetBlock({ width: null, height: null }, shot, null)).toBeNull();
    const picture = asset({ role: "STANDALONE", post: null, params: shot.params });
    expect(targetBlock({ width: 1080, height: 1080 }, picture, null)).toBeNull();
  });

  it("says what will happen before it happens", () => {
    expect(applyPreview(asset(), 4, "PENDING_APPROVAL")).toBe(
      "Makes it v4 of p2's shot. p2 goes back to approval.",
    );
    expect(applyPreview(asset(), null, "APPROVED")).toBe(
      "Makes it the next version of p2's shot. p2 goes back to approval.",
    );
    expect(applyPreview(asset(), 4, "SCHEDULED")).toBe(
      "Makes it v4 of p2's shot. p2 goes back to approval, and its scheduled publish is called off.",
    );
    expect(applyPreview(asset(), 4, "CHANGES_REQUESTED")).toBe(
      "Makes it v4 of p2's shot. p2 isn't in approval, so its approval doesn't change.",
    );
    expect(applyPreview(asset(), 4, null)).toBe("Makes it v4 of p2's shot.");
    const picture = asset({ role: "STANDALONE", post: null, threadId: "t1" });
    expect(applyPreview(picture, 3, null)).toBe(
      "Makes it v3 of this conversation picture. It's on no post, so nothing goes to approval.",
    );
    expect(newPreview("VIDEO", "Bayt Coffee")).toBe(
      "Adds it to EnmoLab as a new video of Bayt Coffee, v1. It's on no post, so nothing goes to approval.",
    );
  });
});

describe("after a draft is used", () => {
  it("says what it did to the post's approval, per outcome", () => {
    const used = applied({ version: 4 });
    expect(applyOutcome({ artifact: used, approval: "reopened" })).toEqual({
      title: "Now v4 of p2's shot",
      description: "p2 is back in approval, on v4.",
    });
    expect(applyOutcome({ artifact: used, approval: "recut" }).description).toBe(
      "p2's platform versions are being cut again from v4; approval opens after.",
    );
    expect(applyOutcome({ artifact: used, approval: "revision" }).description).toBe(
      "The Adapter cuts p2's platform versions again, and QA opens the next approval round.",
    );
    expect(applyOutcome({ artifact: used, approval: "none" }).description).toBe(
      "v4 is now current.",
    );
  });

  it("calls a new picture new, and a picture's next version by its number", () => {
    expect(
      applyOutcome({ artifact: applied({ post: null, version: 1 }), approval: "none" }),
    ).toEqual({ title: "Added as a new picture", description: "v1 is now current." });
    expect(
      applyOutcome({ artifact: applied({ post: null, version: 3 }), approval: "none" }).title,
    ).toBe("Now v3 of the picture");
  });
});
