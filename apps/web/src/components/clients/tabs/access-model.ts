import { t, tPlural } from "@/i18n";

/*
 * The Client access tab's wording. Turning "wait for the client's approval" on takes the posts that
 * were already scheduled, and that the client hasn't approved, off the schedule; the API says how
 * many in `heldPosts` and the screen tells the person. "Approve each publishing time first"
 * (milestone 7) says what it means for the Publisher's times from now on.
 */

/** What to tell the person about the posts the switch held; null when no post was held. */
export function heldPostsNotice(heldPosts: number | undefined): string | null {
  if (!heldPosts || heldPosts < 1) return null;
  return tPlural(heldPosts, {
    one: "{count} scheduled post is now waiting for the client's approval and was taken off the schedule.",
    other:
      "{count} scheduled posts are now waiting for the client's approval and were taken off the schedule.",
  });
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
      title: t("{client}'s posts now wait for the client's approval", { client: clientName }),
      detail:
        heldPostsNotice(saved.heldPosts) ??
        t("A post the team approves is scheduled once the client approves the same version."),
    };
  }
  return {
    title: t("{client}'s posts no longer wait for the client", { client: clientName }),
    detail: t("Posts held for the client's approval go ahead to the Publisher."),
  };
}

/** The switch's own words, so the box and the toast say the same thing. */
export const SCHEDULE_APPROVAL_LABEL = t("Approve each publishing time first");
export const SCHEDULE_APPROVAL_DESCRIPTION = t(
  "Once a post's content is approved, the Publisher suggests a time for each platform. With this on, a manager approves each time in the publishing plan before anything is scheduled. With it off, the Publisher's time is scheduled at once.",
);

/** The toast after "Approve each publishing time first" was saved, either way. */
export function scheduleSavedNotice(
  saved: { scheduleApproval: boolean },
  clientName: string,
): { title: string; detail: string } {
  return saved.scheduleApproval
    ? {
        title: t("{client}'s publishing times now wait for approval", { client: clientName }),
        detail: t(
          "The Publisher's next times show in the publishing plan for a manager to approve.",
        ),
      }
    : {
        title: t("{client}'s publishing times are scheduled at once", { client: clientName }),
        detail: t(
          "The Publisher's new times are scheduled at once. Times already waiting stay in the publishing plan until a manager approves or changes them.",
        ),
      };
}
