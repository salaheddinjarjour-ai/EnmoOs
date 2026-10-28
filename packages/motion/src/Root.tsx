import { loadFont } from "@remotion/fonts";
import { Composition, staticFile } from "remotion";
import { REEL_COMPOSITION_ID } from "./constants";
import { DesignedReel } from "./designed/DesignedReel";
import { calculateDesignedMetadata } from "./designed/metadata";
import { DESIGNED_COMPOSITION_ID, DesignedProps } from "./designed/props";
import { SAMPLE_DESIGNED_PROPS } from "./designed/sample";
import { EnmoReel } from "./EnmoReel";
import { BRAND_FONT_FACES } from "./fonts";
import { calculateReelMetadata } from "./metadata";
import { ReelProps } from "./props";
import { SAMPLE_REEL_PROPS } from "./sample";
import { TALKING_HEAD_COMPOSITION_ID, TalkingHeadProps } from "./talking-head/props";
import { TalkingHeadReel } from "./talking-head/TalkingHeadReel";

/*
 * The Remotion project's root (remotion.ts registers it; scripts/build.ts bundles it). It loads
 * the committed brand TTFs from the bundle's own public directory (packages/providers/fonts), so a
 * render never fetches a font, and registers EnmoReel with its length worked out from the props.
 * The web app's Player doesn't come through here: it renders EnmoReel with the app's own fonts.
 */

for (const face of Object.values(BRAND_FONT_FACES)) {
  void loadFont({
    family: face.family,
    url: staticFile(face.file),
    weight: String(face.weight),
    format: "truetype",
  });
}

export function Root() {
  return (
    <>
      <Composition
        id={REEL_COMPOSITION_ID}
        component={EnmoReel}
        schema={ReelProps}
        defaultProps={SAMPLE_REEL_PROPS}
        calculateMetadata={calculateReelMetadata}
      />
      <Composition
        id={DESIGNED_COMPOSITION_ID}
        component={DesignedReel}
        schema={DesignedProps}
        defaultProps={SAMPLE_DESIGNED_PROPS}
        calculateMetadata={calculateDesignedMetadata}
      />
      <Composition
        id={TALKING_HEAD_COMPOSITION_ID}
        component={TalkingHeadReel}
        schema={TalkingHeadProps}
        width={1080}
        height={1920}
        fps={30}
        durationInFrames={30}
        defaultProps={{
          video: "edit.mp4",
          subject: null,
          audio: null,
          durationInFrames: 30,
          cuts: [{ from: 0, zoom: 1 }],
          moves: [],
          shakes: [],
          transitions: [],
          words: [],
          lines: [],
          captionStyle: "karaoke",
          cards: [],
          captionPlate: 0,
          emphasis: [],
          broll: [],
          cutaways: [],
          backdrops: [],
          endCard: {
            from: 29,
            cta: "",
            line: "",
            url: "",
            image: null,
            video: null,
            theme: "dark",
            logo: null,
          },
          palette: {
            accent: "#51D07D",
            text: "#FFFFFF",
            ink: "#060606",
            alert: "#FF5A6E",
            primary: null,
          },
        }}
        calculateMetadata={({ props }) => {
          // Remotion reads <Composition schema> only in the Studio: parse here, so a render with
          // bad props (an index past the words, a range that ends before it starts) fails before
          // a frame is drawn, as calculateReelMetadata does for EnmoReel.
          const parsed = TalkingHeadProps.parse(props);
          return { durationInFrames: parsed.durationInFrames, props: parsed };
        }}
      />
    </>
  );
}
