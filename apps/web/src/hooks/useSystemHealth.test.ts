import type { HealthItemDto, HealthListResponse } from "@enmo/shared";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { queryKeys } from "./query-keys";
import { showAnswer } from "./useSystemHealth";

/*
 * Setting an item aside (or bringing it back) answers with the list as it stands after. The
 * minute's poll may be in flight when it does: asked before the change, it would answer with the
 * list as it was, and put the item back on screen.
 */

function item(id: string, setAside: boolean): HealthItemDto {
  return {
    id,
    fingerprint: `escalated@${id}`,
    cause: "work",
    source: "alert",
    kind: "escalated",
    title: `${id} needs you.`,
    explanation: null,
    playbook: null,
    retry: null,
    retryNote: null,
    setting: null,
    entityType: "AgentTask",
    entityId: id,
    clientId: null,
    campaignId: null,
    postId: null,
    href: null,
    action: null,
    acknowledged: setAside ? { by: "Rana", at: "2026-11-15T07:00:00.000Z" } : null,
    createdAt: "2026-11-14T08:00:00.000Z",
  };
}

describe("showAnswer", () => {
  it("keeps the answered list when a read asked before the change lands after it", async () => {
    const queryClient = new QueryClient();
    const queryKey = queryKeys.system.health();
    const before: HealthListResponse = { items: [item("t1", false)] };
    const after: HealthListResponse = { items: [item("t1", true)] };

    // The poll: asked before the change, answered after it.
    let answerPoll: (list: HealthListResponse) => void = () => undefined;
    const poll = queryClient
      .fetchQuery({
        queryKey,
        queryFn: () =>
          new Promise<HealthListResponse>((resolve) => {
            answerPoll = resolve;
          }),
      })
      .catch(() => undefined);
    expect(queryClient.getQueryState(queryKey)?.fetchStatus).toBe("fetching");

    await showAnswer(queryClient, after);
    answerPoll(before);
    await poll;

    expect(queryClient.getQueryData(queryKey)).toEqual(after);
    expect(queryClient.getQueryState(queryKey)?.fetchStatus).toBe("idle");
  });

  it("puts the answered list on screen when nothing is in flight", async () => {
    const queryClient = new QueryClient();
    const after: HealthListResponse = { items: [item("t1", true)] };
    await showAnswer(queryClient, after);
    expect(queryClient.getQueryData(queryKeys.system.health())).toEqual(after);
  });
});
