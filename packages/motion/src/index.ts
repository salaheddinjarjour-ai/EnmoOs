/*
 * @enmo/motion: ENMO's Remotion project (DESIGN §F "Adapter formats"), the reel a video variant's
 * scenes become. This entry is browser-safe (the web app's Player imports it); `./props` is the
 * pure half (no React) the API bundles; `./bundle` builds the Remotion bundle (Node, webpack) and
 * src/remotion.ts is its entry point.
 */
export * from "./pure";
export { EnmoReel } from "./EnmoReel";
export { EndCard, endCardNameSize } from "./EndCard";
export { SceneOverlay, scrimGradient, wordStagger } from "./SceneOverlay";
export { calculateReelMetadata } from "./metadata";
export { SAMPLE_REEL_PROPS } from "./sample";
export { DesignedReel } from "./designed/DesignedReel";
export { calculateDesignedMetadata } from "./designed/metadata";
export { SAMPLE_DESIGNED_PROPS, SAMPLE_DESIGNED_SPEC } from "./designed/sample";
