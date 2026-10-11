import { describe, expect, it } from "vitest";
import { heldPostsNotice } from "./access-model";

describe("heldPostsNotice", () => {
  it("says how many scheduled posts now wait for the client, in the plural", () => {
    expect(heldPostsNotice(3)).toBe(
      "3 scheduled posts are now waiting for the client's approval and were taken off the schedule.",
    );
  });

  it("says it in the singular for one post", () => {
    expect(heldPostsNotice(1)).toBe(
      "1 scheduled post is now waiting for the client's approval and was taken off the schedule.",
    );
  });

  it("says nothing when no post was held, or the answer does not say", () => {
    expect(heldPostsNotice(0)).toBeNull();
    expect(heldPostsNotice(undefined)).toBeNull();
  });
});
