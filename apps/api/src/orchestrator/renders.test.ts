import { renderPlaceholder } from "@enmo/providers";
import { defaultVisualStyle } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { imageSize } from "./renders";

/*
 * The render loop's check that a download is a whole image before the take goes READY. A cut-off
 * PNG must fail it every time, including while other sharp work runs alongside (the media workers
 * render, cut and review concurrently), or the take is stored and its review can never decode it.
 */

const style = defaultVisualStyle();

function placeholder(seed: number): Promise<Buffer> {
  return renderPlaceholder({
    width: 1080,
    height: 1920,
    palette: style.palette,
    fonts: style.typography,
    text: "Golden hour: the iced line after iftar",
    detail: "Cold brew poured over ice at dusk, steam off the glass",
    footer: "MOCK · s1 · v1",
    label: "Qahwa Co",
    tag: "9:16",
    seed,
  });
}

describe("imageSize", () => {
  it("measures a whole image", async () => {
    expect(await imageSize(await placeholder(1))).toEqual({ width: 1080, height: 1920 });
  });

  it("refuses a cut-off download every time, even under concurrent sharp work", async () => {
    const png = await placeholder(1);
    const work: Promise<unknown>[] = [];
    const outcomes: boolean[] = [];
    for (let i = 0; i < 48; i += 1) {
      work.push(placeholder(100 + i));
      // A fresh buffer each time, as each download gives.
      const cut = Buffer.from(png.subarray(0, Math.floor(png.length / 2)));
      work.push(
        imageSize(cut).then(
          () => outcomes.push(true),
          () => outcomes.push(false),
        ),
      );
    }
    await Promise.all(work);
    expect(outcomes).toHaveLength(48);
    expect(outcomes.filter(Boolean)).toEqual([]);
  }, 60_000);
});
