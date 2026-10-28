import type { CalculateMetadataFunction } from "remotion";
import { designedMetadata, parseDesignedProps, type DesignedProps } from "./props";

/**
 * Validates the props (Remotion only reads <Composition schema> in the Studio) and sizes the
 * composition from them: a render with bad props fails here, before any frame is drawn.
 */
export const calculateDesignedMetadata: CalculateMetadataFunction<DesignedProps> = ({ props }) => {
  const parsed = parseDesignedProps(props);
  return {
    ...designedMetadata(parsed),
    props: parsed,
    defaultCodec: "h264",
    defaultPixelFormat: "yuv420p",
    defaultOutName: "enmo-designed.mp4",
  };
};
