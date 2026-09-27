import { DEFAULT_VISUAL_STYLE } from "@enmo/shared";
import type { ReelProps } from "./props";

/*
 * Props for the Remotion Studio and a smoke render without any real media: two inline SVG stills
 * (so nothing is fetched), one overlay of each kind, the default visual style and an end card.
 */

function gradientStill(from: string, to: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>` +
    `</linearGradient></defs><rect width="1080" height="1920" fill="url(#g)"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const SAMPLE_REEL_PROPS: ReelProps = {
  scenes: [
    {
      sceneIndex: 0,
      kind: "IMAGE",
      src: gradientStill("#1C1C1F", "#060606"),
      durationInFrames: 60,
      clipFrames: null,
      overlays: [
        {
          text: "Every pixel has intent.",
          position: "bottom",
          align: "left",
          style: "headline",
          scrim: "soft",
        },
      ],
    },
    {
      sceneIndex: 1,
      kind: "IMAGE",
      src: gradientStill("#2A2A2E", "#0C0C0D"),
      durationInFrames: 60,
      clipFrames: null,
      overlays: [
        {
          text: "Every post has a memory, and every scene its own words.",
          position: "center",
          align: "center",
          style: "caption",
          scrim: "strong",
        },
      ],
    },
  ],
  palette: { ...DEFAULT_VISUAL_STYLE.palette },
  fonts: { ...DEFAULT_VISUAL_STYLE.typography },
  endCard: { name: "ENMO" },
};
