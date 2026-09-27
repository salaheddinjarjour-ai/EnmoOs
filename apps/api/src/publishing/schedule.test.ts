import type { CopywriterOutput, VariantFrameParams } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import type { Deps } from "../deps";
import { variantProblem, type CheckedFrame, type VariantCheck } from "./schedule";

/*
 * What stops a variant from being scheduled (variantProblem): the rules a publish would break, and
 * the client's banned words in everything that goes out with it, exactly as the publish guard
 * scans it (guards.ts publishedText), the Adapter's overlay words included.
 */

const COPY: CopywriterOutput = {
  caption: "Cold brew, warm evenings.",
  hashtags: ["#Ramadan"],
  cta: "Order tonight",
  altText: "An iced latte on a windowsill at sunset",
  platformCaptions: [{ platform: "INSTAGRAM", caption: "Cold brew after iftar." }],
  script: null,
  slides: null,
  onScreenText: "Iced, after iftar",
};

const deps = {
  config: { PUBLIC_ASSET_BASE_URL: "https://api.enmo.test/files" } as Deps["config"],
  storage: { publicUrl: (key: string) => `https://files.enmo.test/${key}` } as Deps["storage"],
};

function frame(overlayText: string): CheckedFrame {
  const params: VariantFrameParams = {
    sourceAssetId: "master_1",
    crop: { focusX: 0.5, focusY: 0.5, zoom: 1 },
    overlay: {
      text: overlayText,
      position: "bottom",
      align: "center",
      style: "headline",
      scrim: "soft",
    },
    taskId: null,
  };
  return {
    id: "frame_1",
    status: "READY",
    url: "https://files.enmo.test/clients/c1/frame_1.jpg",
    mimeType: "image/jpeg",
    width: 1080,
    height: 1350,
    position: 0,
    parentAssetId: "master_1",
    params: JSON.parse(JSON.stringify(params)) as CheckedFrame["params"],
  };
}

function check(overrides: Partial<VariantCheck> = {}): VariantCheck {
  return {
    platform: "INSTAGRAM",
    postType: "STATIC",
    variantId: "variant_1",
    format: "PORTRAIT_4_5",
    caption: "Cold brew after iftar.",
    hashtags: ["#Ramadan"],
    copy: COPY,
    takes: [],
    frames: [frame("Iced, after iftar")],
    video: null,
    bannedWords: [],
    ...overrides,
  };
}

describe("variantProblem", () => {
  it("lets a variant whose text and frames are clean go out", () => {
    expect(variantProblem(deps, check({ bannedWords: ["cheap"] }))).toBeNull();
  });

  it("refuses the client's banned words in the words the Adapter set on a frame", () => {
    // The Adapter writes its own overlay words: here they differ from the copy's on-screen text.
    const problem = variantProblem(
      deps,
      check({ frames: [frame("Cheap, cold, fast")], bannedWords: ["cheap"] }),
    );
    expect(problem).toBe(`it uses the client's banned words "cheap"`);
  });

  it("refuses them in the caption too, as before", () => {
    const problem = variantProblem(
      deps,
      check({ caption: "Cheap cold brew.", bannedWords: ["cheap"] }),
    );
    expect(problem).toBe(`it uses the client's banned words "cheap"`);
  });
});
