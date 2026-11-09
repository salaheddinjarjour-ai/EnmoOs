import { describe, expect, it } from "vitest";
import { blockedReason, isBringable, kindOfName } from "./design-artifacts";

/* The rules that need no daemon or database: what a file would be, and what may be brought in. */

describe("kindOfName", () => {
  it("reads the name only as a first guess: pictures, videos, and everything else a file", () => {
    expect(kindOfName("poster.PNG")).toBe("IMAGE");
    expect(kindOfName("a/b/photo.jpeg")).toBe("IMAGE");
    expect(kindOfName("hero.webp")).toBe("IMAGE");
    expect(kindOfName("reel/clip.mp4")).toBe("VIDEO");
    expect(kindOfName("phone.MOV")).toBe("VIDEO");
    expect(kindOfName("sketch.svg")).toBe("FILE");
    expect(kindOfName("loop.gif")).toBe("FILE");
    expect(kindOfName("deck/index.html")).toBe("FILE");
    expect(kindOfName("README")).toBe("FILE");
  });
});

describe("isBringable", () => {
  it("leaves out the brand file, hidden files, manifests and anything but a plain relative path", () => {
    expect(isBringable("poster.png")).toBe(true);
    expect(isBringable("deck/slides/one.png")).toBe(true);
    expect(isBringable("ENMO-BRAND.md")).toBe(false);
    expect(isBringable(".file-versions/poster.png")).toBe(false);
    expect(isBringable("deck/.hidden.png")).toBe(false);
    expect(isBringable("poster.png.artifact.json")).toBe(false);
    expect(isBringable("../outside.png")).toBe(false);
    expect(isBringable("/etc/passwd")).toBe(false);
    expect(isBringable("a//b.png")).toBe(false);
    expect(isBringable("a\\b.png")).toBe(false);
  });
});

describe("blockedReason", () => {
  it("says why a file can't come in: empty, or over its kind's limit", () => {
    expect(blockedReason("IMAGE", 0)).toBe("It's empty.");
    expect(blockedReason("IMAGE", 25 * 1024 * 1024)).toBeNull();
    expect(blockedReason("IMAGE", 25 * 1024 * 1024 + 1)).toBe(
      "It's larger than 25 MB, the most ENMO takes for a picture.",
    );
    expect(blockedReason("VIDEO", 60 * 1024 * 1024)).toBeNull();
    expect(blockedReason("VIDEO", 100 * 1024 * 1024 + 1)).toBe(
      "It's larger than 100 MB, the most ENMO takes for a video.",
    );
    expect(blockedReason("FILE", 26 * 1024 * 1024)).toBe(
      "It's larger than 25 MB, the most ENMO takes for a file.",
    );
  });
});
