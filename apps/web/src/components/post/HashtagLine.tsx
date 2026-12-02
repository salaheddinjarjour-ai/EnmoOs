import { Fragment } from "react";
import { hashtagLine } from "./variants";

/**
 * A post's hashtags on one line. Each is isolated, so a "#" stays in front of its own word whichever
 * way the line around it runs.
 */
export function HashtagLine({ hashtags }: { hashtags: readonly string[] }) {
  return hashtagLine(hashtags)
    .split(" ")
    .map((tag, index) => (
      <Fragment key={index}>
        {index > 0 ? " " : null}
        <bdi>{tag}</bdi>
      </Fragment>
    ));
}
