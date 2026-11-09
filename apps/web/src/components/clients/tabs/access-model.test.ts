import { describe, expect, it } from "vitest";
import { heldPostsNotice, scheduleSavedNotice, switchSavedNotice } from "./access-model";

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

describe("scheduleSavedNotice", () => {
  it("says what the publishing-time switch means from now on, either way", () => {
    expect(scheduleSavedNotice({ scheduleApproval: true }, "Audit Co")).toEqual({
      title: "Audit Co's publishing times now wait for approval",
      detail: "The Publisher's next times show in the publishing plan for a manager to approve.",
    });
    expect(scheduleSavedNotice({ scheduleApproval: false }, "Audit Co")).toEqual({
      title: "Audit Co's publishing times are scheduled at once",
      detail:
        "The Publisher's new times are scheduled at once. Times already waiting stay in the publishing plan until a manager approves or changes them.",
    });
  });
});
