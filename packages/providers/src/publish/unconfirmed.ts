import {
  hasUnconfirmedPost as hasUnconfirmedMetaPost,
  withoutPostingMarker as withoutMetaPostingMarker,
} from "./meta-progress";
import { TIKTOK_INIT_MARKER } from "./tiktok-post";

/*
 * What a job's containerId says about a post-creating call that went out unanswered, whichever
 * publisher recorded it: Meta's `posting` progress (meta-progress.ts) or TikTok's init marker
 * (tiktok-post.ts). The publish service words a stalled job's alert with it, and a teammate's
 * retry, having checked the platform, clears it.
 */

/** Whether the platform may already have the post, so people must check before it goes again. */
export function hasUnconfirmedPost(containerId: string | null): boolean {
  if (containerId === null) return false;
  return containerId === TIKTOK_INIT_MARKER || hasUnconfirmedMetaPost(containerId);
}

/**
 * The containerId a retry resumes from once a person has checked the platform: Meta's progress
 * without its posting mark, nothing for a TikTok init that never recorded its publish_id (the
 * retry initialises again), and anything else as it is.
 */
export function withoutPostingMarker(containerId: string): string | null {
  if (containerId === TIKTOK_INIT_MARKER) return null;
  return withoutMetaPostingMarker(containerId);
}
