import { describe, expect, it } from "vitest";
import { heldPostsNotice, switchSavedNotice } from "./access-model";

describe("switchSavedNotice", () => {
  it("confirms the save either way, with the held posts when it turned on", () => {
    expect(switchSavedNotice({ requireClientApproval: true, heldPosts: 2 }, "Audit Co")).toEqual({
      title: "Audit Co's posts now wait for the client's approval",
      detail:
        "2 scheduled posts are now waiting for the client's approval and were taken off the schedule.",
    });
    expect(switchSavedNotice({ requireClientApproval: true }, "Audit Co")).toEqual({
      title: "Audit Co's posts now wait for the client's approval",
      detail: "A post the team approves is scheduled once the client approves the same version.",
    });
    expect(switchSavedNotice({ requireClientApproval: false, heldPosts: 0 }, "Audit Co")).toEqual({
      title: "Audit Co's posts no longer wait for the client",
      detail: "Posts held for the client's approval go ahead to the Publisher.",
    });
  });
});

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
