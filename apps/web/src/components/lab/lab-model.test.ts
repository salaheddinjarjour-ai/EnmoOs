import { describe, expect, it } from "vitest";
import { EMPTY_FILTERS } from "@/components/vault/vault-model";
import {
  downloadName,
  downloadPath,
  extensionOf,
  fileSlug,
  namesLine,
  planZip,
  renderProgress,
  shelfOf,
  uniquePaths,
  usualRenderLabel,
  videoShelfNote,
  withClient,
  withShelf,
  zipFileName,
} from "./lab-model";

const T0 = Date.parse("2027-02-01T10:00:00.000Z");
const at = (seconds: number) => T0 + seconds * 1000;
const created = new Date(T0).toISOString();

const take = {
  kind: "IMAGE" as const,
  mimeType: "image/png",
  url: "https://files.example/clients/c/assets/a.png",
  role: "SHOT" as const,
  campaign: { id: "c1", name: "Ramadan iced line" },
  post: { id: "p1", ref: "p3", type: "REEL" as const },
  shotId: "s2",
  version: 2,
  position: null,
  aspectRatio: "9:16" as const,
};

describe("shelves", () => {
  it("maps the kind and variants filters to a shelf and back", () => {
    expect(shelfOf(EMPTY_FILTERS)).toBe("all");
    for (const shelf of ["all", "video", "image", "frames"] as const) {
      expect(shelfOf(withShelf(EMPTY_FILTERS, shelf))).toBe(shelf);
    }
    expect(withShelf({ ...EMPTY_FILTERS, kind: "VIDEO" }, "frames")).toMatchObject({
      kind: null,
      variants: true,
    });
  });

  it("keeps a campaign only while it belongs to the picked client", () => {
    const owner = (id: string) => ({ c1: "cl1", c2: "cl2" })[id];
    const filters = { ...EMPTY_FILTERS, clientId: "cl1", campaignId: "c1", q: "latte" };
    expect(withClient(filters, "cl1", owner)).toEqual(filters);
    expect(withClient(filters, "cl2", owner)).toEqual({
      ...filters,
      clientId: "cl2",
      campaignId: null,
    });
    expect(withClient(filters, null, owner)).toEqual({ ...filters, clientId: null });
  });
});

describe("videoShelfNote", () => {
  const mock = { provider: "mock" };
  const real = { provider: "higgsfield" };

  it("says the Videos shelf holds pictures when the test server drew them", () => {
    expect(videoShelfNote("video", [mock, mock])).toBe(
      "The test server drew a picture in place of each video shot here: none of these is a video.",
    );
    expect(videoShelfNote("video", [mock, real, real])).toBe(
      "1 of these 3 are pictures the test server drew in place of a video shot, not videos.",
    );
  });

  it("says nothing over real videos, an empty shelf, or another shelf", () => {
    expect(videoShelfNote("video", [real])).toBeNull();
    expect(videoShelfNote("video", [])).toBeNull();
    for (const shelf of ["all", "image", "frames"] as const) {
      expect(videoShelfNote(shelf, [mock])).toBeNull();
    }
  });
});

describe("renderProgress", () => {
  it("shows a sliver while queued", () => {
    expect(
      renderProgress({ kind: "VIDEO", status: "QUEUED", createdAt: created }, at(500)),
    ).toEqual({
      fraction: 0.04,
      label: "Waiting for a render slot",
      usual: "Usually ready in about 3 min",
      overdue: false,
    });
  });

  it("counts down from the typical render time for the kind", () => {
    const video = (seconds: number) =>
      renderProgress({ kind: "VIDEO", status: "RENDERING", createdAt: created }, at(seconds));
    expect(video(0)).toMatchObject({ label: "About 3 min left", overdue: false });
    expect(video(90).fraction).toBeCloseTo(0.5);
    expect(video(90).label).toBe("About 2 min left");
    expect(video(150).label).toBe("Less than a minute left");
    expect(video(400)).toMatchObject({
      fraction: 0.95,
      label: "Taking longer than usual",
      overdue: true,
    });
  });

  it("never runs backwards on a clock that is behind the server", () => {
    const image = renderProgress(
      { kind: "IMAGE", status: "RENDERING", createdAt: created },
      at(-30),
    );
    expect(image.fraction).toBe(0.04);
    expect(image.label).toBe("Less than a minute left");
  });

  it("phrases the usual time per kind", () => {
    expect(usualRenderLabel("IMAGE")).toBe("Usually ready in under a minute");
    expect(usualRenderLabel("VIDEO")).toBe("Usually ready in about 3 min");
  });
});

describe("download names", () => {
  it("slugs names safely, keeping non-Latin scripts", () => {
    expect(fileSlug("Ramadan: Iced / Line!")).toBe("ramadan-iced-line");
    expect(fileSlug("باردا باك")).toBe("باردا-باك");
    expect(fileSlug("  ../  ")).toBe("untitled");
    expect(fileSlug("", "client")).toBe("client");
  });

  it("takes the extension from the MIME type, then the URL, then the kind", () => {
    expect(extensionOf(take)).toBe("png");
    expect(extensionOf(take, "video/mp4; codecs=avc1")).toBe("mp4");
    expect(extensionOf({ ...take, mimeType: null, url: "https://x/y/clip.MOV?sig=1" })).toBe("mov");
    expect(extensionOf({ ...take, kind: "VIDEO", mimeType: null, url: null })).toBe("mp4");
  });

  it("files takes under their campaign and frames in a frames folder", () => {
    expect(downloadPath(take)).toBe("ramadan-iced-line/p3-s2-v2.png");
    expect(downloadName(take, "video/mp4")).toBe("p3-s2-v2.mp4");
    expect(downloadPath({ ...take, role: "VARIANT_FRAME", position: 0, aspectRatio: "4:5" })).toBe(
      "ramadan-iced-line/frames/p3-frame-1-4x5.png",
    );
    expect(downloadPath({ ...take, campaign: null, post: null, shotId: null })).toBe(
      "no-campaign/take-v2.png",
    );
  });

  it("numbers repeated paths", () => {
    expect(uniquePaths(["a/x.png", "a/x.png", "a/y", "a/y", "a/x.png"])).toEqual([
      "a/x.png",
      "a/x-2.png",
      "a/y",
      "a/y-2",
      "a/x-3.png",
    ]);
  });

  it("dates the zip in the viewer's zone", () => {
    expect(zipFileName("Barada Pack", new Date(2026, 9, 9, 23, 30))).toBe(
      "barada-pack-enmo-lab-2026-10-09.zip",
    );
  });
});

describe("planZip", () => {
  it("takes the newest files that fit, and leaves the rest", () => {
    const files = [{ bytes: 600 }, { bytes: 500 }, { bytes: 300 }, { bytes: 100 }];
    expect(planZip(files, 1000)).toEqual({
      take: [{ bytes: 600 }, { bytes: 300 }, { bytes: 100 }],
      leave: [{ bytes: 500 }],
    });
  });

  it("counts a file of unknown size as a sizeable one", () => {
    expect(planZip([{ bytes: null }], 1_000_000).leave).toHaveLength(1);
    expect(planZip([{ bytes: null }]).take).toHaveLength(1);
  });
});

describe("namesLine", () => {
  it("names the first files and counts the rest", () => {
    const a = { ...take, shotId: "s1" };
    const b = { ...take, shotId: "s2" };
    const c = { ...take, shotId: "s3" };
    expect(namesLine([a])).toBe("p3-s1-v2.png");
    expect(namesLine([a, b])).toBe("p3-s1-v2.png and p3-s2-v2.png");
    expect(namesLine([a, b, c])).toBe("p3-s1-v2.png, p3-s2-v2.png and 1 more");
  });
});
