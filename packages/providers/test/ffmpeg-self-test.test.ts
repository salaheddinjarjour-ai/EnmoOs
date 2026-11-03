import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_VISUAL_STYLE } from "@enmo/shared";
import { planAssembly } from "../src/video/ffmpeg-args";
import type { VideoClip } from "../src";

/*
 * deploy/hostinger/api-ffmpeg.mjs ships on its own, so it spells out the options of the real
 * assembly instead of importing them. This fails when the two drift apart: the start check is only
 * worth something while it asks the binary to do what the assembly will.
 */

const moduleUrl = pathToFileURL(
  path.resolve(import.meta.dirname, "../../../deploy/hostinger/api-ffmpeg.mjs"),
).href;
const { selfTestArgs } = (await import(moduleUrl)) as {
  selfTestArgs: () => { render: string[]; poster: string[] };
};

/** A filtergraph as a set of filters, with labels, numbers and colours taken out. */
function shapes(graph: string): string[] {
  const filters: string[] = [];
  for (const chain of graph.split(";")) {
    let quoted = false;
    let current = "";
    for (const char of chain) {
      if (char === "'") quoted = !quoted;
      if (char === "," && !quoted) {
        filters.push(current);
        current = "";
      } else {
        current += char;
      }
    }
    filters.push(current);
  }
  const normal = filters.map((filter) =>
    filter
      .replace(/^(\[[^\]]*\])+/, "")
      .replace(/(\[[^\]]*\])+$/, "")
      .replace(/0x[0-9A-F]{6}/g, "COLOUR")
      .replace(/\d+(\.\d+)?/g, "N"),
  );
  return [...new Set(normal)].sort();
}

const graphOf = (args: readonly string[]) => args[args.indexOf("-filter_complex") + 1]!;

/** What comes before the first input. */
const beforeInputs = (args: readonly string[]) =>
  args.slice(
    0,
    args.findIndex((arg) => arg === "-t" || arg === "-i" || arg === "-f" || arg === "-threads"),
  );

/** The output options: between the audio map and the output's own length. */
function encoding(args: readonly string[]): string[] {
  const start = args.lastIndexOf("-map") + 2;
  return args.slice(start, args.lastIndexOf("-t"));
}

describe("the start check's self-test", () => {
  it("asks the binary for what a real assembly asks for", async () => {
    const still = {
      kind: "IMAGE",
      url: null,
      mimeType: "image/png",
      durationSec: 2,
      renderedSec: null,
      posterKey: null,
    } as const;
    const clips: VideoClip[] = [
      {
        sceneIndex: 0,
        kind: "VIDEO",
        storageKey: "clients/c1/assets/clip0.mp4",
        url: null,
        mimeType: "video/mp4",
        durationSec: 2,
        renderedSec: 5,
        posterKey: null,
      },
      { ...still, sceneIndex: 1, storageKey: "clients/c1/assets/still1.png" },
      { ...still, sceneIndex: 2, storageKey: "clients/c1/assets/still2.png" },
    ];
    const plan = await planAssembly(
      {
        clips,
        overlays: [0, 1].map((sceneIndex) => ({
          sceneIndex,
          text: "Iced",
          position: "bottom",
          align: "center",
          style: "headline",
          scrim: "soft",
        })),
        outKey: "clients/c1/videos/var1-v1.mp4",
        fonts: { display: "SPACE_GROTESK", body: "INTER" },
        palette: DEFAULT_VISUAL_STYLE.palette,
      },
      (text, _font, size) => Promise.resolve([...text].length * size * 0.5),
    );
    const { render, poster } = selfTestArgs();

    expect(shapes(graphOf(render))).toEqual(shapes(graphOf(plan.args)));
    expect(beforeInputs(render)).toEqual(beforeInputs(plan.args));
    expect(encoding(render)).toEqual(encoding(plan.args));
    expect(render.at(-1)).toBe(plan.args.at(-1));
    expect(render).toContain("anullsrc=channel_layout=stereo:sample_rate=48000");
    expect(plan.args).toContain("anullsrc=channel_layout=stereo:sample_rate=48000");
    expect(poster).toEqual(plan.posterArgs);
    for (const args of [render, plan.args, poster]) {
      args.forEach((arg, index) => {
        if (arg === "-i") expect(args.slice(index - 2, index)).toEqual(["-threads", "1"]);
      });
    }
  });
});
