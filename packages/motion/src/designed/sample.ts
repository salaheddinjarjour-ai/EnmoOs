import { DEFAULT_VISUAL_STYLE, type CompositionSpec } from "@enmo/shared";
import { parseDesignedProps, type DesignedProps } from "./props";

/*
 * Props for the Remotion Studio and a smoke render without any real media: three inline SVG
 * gradient stills (so nothing is fetched), an Arabic card with a kashida stretch, an English card
 * with a key word and a pop, both typing styles, a stroke, a punch cut-in and a crossfade, a chips
 * cutaway, the pulse bed (no file in the Studio, so silent) and a dark end card.
 */

function gradientStill(from: string, to: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>` +
    `</linearGradient></defs><rect width="1080" height="1920" fill="url(#g)"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const SAMPLE_DESIGNED_SPEC: CompositionSpec = {
  scenes: [
    {
      sceneIndex: 0,
      treatment: "push",
      cutIn: "cut",
      cards: [
        {
          startSec: 0.2,
          endSec: 2.4,
          lines: [
            { text: "الفكرة واحدة", size: "small", emphasis: [] },
            {
              text: "كل بطاقة",
              size: "large",
              emphasis: [
                { wordIndex: 1, kind: "stretch", tone: "accent", icon: "none", kashidaSplit: 2 },
              ],
            },
          ],
          anim: "type",
          placement: "lower",
          stroke: "underline",
          strokeTone: "accent",
          punch: "soft",
          plate: false,
        },
      ],
      cutaway: { kind: "none", title: "", items: [] },
    },
    {
      sceneIndex: 1,
      treatment: "drift",
      cutIn: "punch",
      cards: [
        {
          startSec: 0.3,
          endSec: 2.8,
          lines: [
            {
              text: "Every pixel",
              size: "medium",
              emphasis: [
                { wordIndex: 1, kind: "key", tone: "accent", icon: "none", kashidaSplit: 0 },
              ],
            },
            {
              text: "has intent",
              size: "large",
              emphasis: [
                { wordIndex: 1, kind: "pop", tone: "alert", icon: "none", kashidaSplit: 0 },
              ],
            },
          ],
          anim: "rise",
          placement: "lower",
          stroke: "none",
          strokeTone: "text",
          punch: "hard",
          plate: true,
        },
      ],
      cutaway: { kind: "none", title: "", items: [] },
    },
    {
      sceneIndex: 2,
      treatment: "hold",
      cutIn: "fade",
      cards: [
        {
          startSec: 0.3,
          endSec: 2.2,
          lines: [{ text: "Pick one", size: "large", emphasis: [] }],
          anim: "type",
          placement: "lower",
          stroke: "swoosh",
          strokeTone: "accent",
          punch: "none",
          plate: false,
        },
      ],
      cutaway: {
        kind: "chips",
        title: "What we make",
        items: [
          { label: "Reels", value: "" },
          { label: "Carousels", value: "" },
          { label: "Stories", value: "" },
        ],
      },
    },
  ],
  music: { bed: "pulse" },
  endCard: {
    headline: "Start with one reel",
    line: "Every post has a memory",
    contact: "enmo.marketing",
    theme: "dark",
  },
  notes: "A sample composition for the Studio: one idea per card, the hit on the end card.",
};

export const SAMPLE_DESIGNED_PROPS: DesignedProps = parseDesignedProps({
  scenes: [
    {
      sceneIndex: 0,
      kind: "IMAGE",
      src: gradientStill("#1C1C1F", "#060606"),
      durationInFrames: 78,
      clipFrames: null,
    },
    {
      sceneIndex: 1,
      kind: "IMAGE",
      src: gradientStill("#2A2A2E", "#0C0C0D"),
      durationInFrames: 90,
      clipFrames: null,
    },
    {
      sceneIndex: 2,
      kind: "IMAGE",
      src: gradientStill("#1A2230", "#07090D"),
      durationInFrames: 72,
      clipFrames: null,
    },
  ],
  spec: SAMPLE_DESIGNED_SPEC,
  palette: { ...DEFAULT_VISUAL_STYLE.palette },
  fonts: { ...DEFAULT_VISUAL_STYLE.typography },
  brandName: "ENMO",
  musicSrc: null,
  captionFontUrl: null,
});
