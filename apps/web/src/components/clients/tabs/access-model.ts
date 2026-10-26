/*
 * The Client access tab's wording. Turning "wait for the client's approval" on takes the posts that
 * were already scheduled, and that the client hasn't approved, off the schedule; the API says how
 * many in `heldPosts` and the screen tells the person.
 */

/** What to tell the person about the posts the switch held; null when no post was held. */
export function heldPostsNotice(heldPosts: number | undefined): string | null {
  if (!heldPosts || heldPosts < 1) return null;
  return heldPosts === 1
    ? "1 scheduled post is now waiting for the client's approval and was taken off the schedule."
    : `${heldPosts} scheduled posts are now waiting for the client's approval and were taken off the schedule.`;
}

/**
 * The toast after the switch was saved, either way: the save landed, what it means from now on,
 * and (turning it on) how many scheduled posts it held. A flipped checkbox alone doesn't say the
 * save reached the API.
 */
export function switchSavedNotice(
  saved: { requireClientApproval: boolean; heldPosts?: number },
  clientName: string,
): { title: string; detail: string } {
  if (saved.requireClientApproval) {
    return {
      title: `${clientName}'s posts now wait for the client's approval`,
      detail:
        heldPostsNotice(saved.heldPosts) ??
        "A post the team approves is scheduled once the client approves the same version.",
    };
  }
  return {
    title: `${clientName}'s posts no longer wait for the client`,
    detail: "Posts held for the client's approval go ahead to the Publisher.",
  };
}
