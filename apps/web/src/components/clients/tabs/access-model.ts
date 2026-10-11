/*
 * The Client access tab's wording. Turning "wait for the client's approval" on takes the posts that
 * were already scheduled, and that the client hasn't approved, off the schedule; the API says how
 * many in `heldPosts` and the screen tells the person.
 */

/** What to tell the person after the switch was saved; null when no post was held. */
export function heldPostsNotice(heldPosts: number | undefined): string | null {
  if (!heldPosts || heldPosts < 1) return null;
  return heldPosts === 1
    ? "1 scheduled post is now waiting for the client's approval and was taken off the schedule."
    : `${heldPosts} scheduled posts are now waiting for the client's approval and were taken off the schedule.`;
}
