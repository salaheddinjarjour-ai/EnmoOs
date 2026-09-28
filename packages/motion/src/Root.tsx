import { loadFont } from "@remotion/fonts";
import { Composition, staticFile } from "remotion";
import { REEL_COMPOSITION_ID } from "./constants";
import { EnmoReel } from "./EnmoReel";
import { BRAND_FONT_FACES } from "./fonts";
import { calculateReelMetadata } from "./metadata";
import { ReelProps } from "./props";
import { SAMPLE_REEL_PROPS } from "./sample";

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
    <Composition
      id={REEL_COMPOSITION_ID}
      component={EnmoReel}
      schema={ReelProps}
      defaultProps={SAMPLE_REEL_PROPS}
      calculateMetadata={calculateReelMetadata}
    />
  );
}
