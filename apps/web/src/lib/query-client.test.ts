import { CapabilitiesResponse } from "@enmo/shared";
import { focusManager, QueryObserver, type QueryObserverResult } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { ApiError } from "./api";
import { makeQueryClient } from "./query-client";

/*
 * The retry rule every query shares. TanStack Query holds a retry while the tab is hidden (a
 * background tab, a covered window), and until the retries run out a query that has failed is
 * still "pending": Developer > Status showed skeletons for as long as that lasted.
 */

afterEach(() => focusManager.setFocused(undefined));

/** Watches `queryFn` the way a mounted component does for `ms`, then reports what it would show. */
async function watch<T>(
  queryFn: () => Promise<T>,
  ms: number,
): Promise<{ result: QueryObserverResult<T>; calls: number }> {
  let calls = 0;
  const client = makeQueryClient();
  const observer = new QueryObserver(client, {
    queryKey: ["watched"],
    queryFn: () => {
      calls += 1;
      return queryFn();
    },
  });
  const unsubscribe = observer.subscribe(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, ms));
  const result = observer.getCurrentResult();
  unsubscribe();
  client.clear();
  return { result, calls };
}

describe("makeQueryClient", () => {
  it("doesn't retry an answer the DTO can't read, so its error shows at once, even in a hidden tab", async () => {
    focusManager.setFocused(false);
    const { result, calls } = await watch(
      () => Promise.resolve(CapabilitiesResponse.parse({ llm: { provider: "mock" } })),
      1200,
    );
    expect(result.status).toBe("error");
    expect(calls).toBe(1);
  });

  it("still retries what may pass (a dropped connection, a 5xx) and not a refusal", async () => {
    const busy = await watch(
      () => Promise.reject(new ApiError(503, "UNAVAILABLE", "Try again shortly")),
      1300,
    );
    expect(busy.calls).toBe(2);
    expect(busy.result.status).toBe("pending");
    const refused = await watch(
      () => Promise.reject(new ApiError(403, "FORBIDDEN", "Not for your role")),
      1300,
    );
    expect(refused.calls).toBe(1);
    expect(refused.result.status).toBe("error");
  });
});
