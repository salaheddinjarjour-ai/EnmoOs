import type { CalculateMetadataFunction } from "remotion";
import { parseReelProps, reelMetadata, type ReelProps } from "./props";

/**
 * Validates the props (Remotion only reads <Composition schema> in the Studio) and sizes the
 * composition from them: a render with bad props fails here, before any frame is drawn.
 */
export const calculateReelMetadata: CalculateMetadataFunction<ReelProps> = ({ props }) => {
  const parsed = parseReelProps(props);
  return {
    ...reelMetadata(parsed),
    props: parsed,
    defaultCodec: "h264",
    defaultPixelFormat: "yuv420p",
    defaultOutName: "enmo-reel.mp4",
  };
};
