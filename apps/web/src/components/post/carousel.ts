/*
 * The carousel viewer's stepping (CarouselViewer): arrows, the keyboard and swipes move one slide
 * at a time and stop at either end, as a feed carousel does. Pure, so it is unit-tested.
 */

/** `index` kept on a slide of a `count`-slide carousel. */
export function clampSlide(index: number, count: number): number {
  if (count <= 0 || !Number.isFinite(index)) return 0;
  return Math.min(Math.max(Math.trunc(index), 0), count - 1);
}

/** "2 / 5" */
export function slidePosition(index: number, count: number): string {
  return count <= 0 ? "0 / 0" : `${clampSlide(index, count) + 1} / ${count}`;
}

/** The slide a key moves to (arrows by one, Home and End to the ends), or null for other keys. */
export function slideForKey(key: string, index: number, count: number): number | null {
  switch (key) {
    case "ArrowLeft":
      return clampSlide(index - 1, count);
    case "ArrowRight":
      return clampSlide(index + 1, count);
    case "Home":
      return 0;
    case "End":
      return clampSlide(count - 1, count);
    default:
      return null;
  }
}

/** How far a finger must travel sideways before a touch counts as a swipe. */
export const SWIPE_MIN_PX = 40;

/**
 * The step a touch gesture makes: +1 for a swipe to the left (the next slide comes in from the
 * right), -1 for one to the right, 0 when it was short or mostly vertical (a scroll).
 */
export function swipeStep(dx: number, dy: number, minPx: number = SWIPE_MIN_PX): -1 | 0 | 1 {
  if (Math.abs(dx) < minPx || Math.abs(dx) <= Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}
