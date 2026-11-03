import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "./query-keys";
import { prefetchAllClientsDashboard } from "./useDashboard";

/*
 * Command Center's all-clients tab renders only once the clients have landed. Its reads go out with
 * the page's first ones instead (CommandCenter), under the keys its hooks read, so the tab joins
 * them rather than starting a second round of requests.
 */

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  // The answers don't matter here: what was asked for, and under which key, does.
  fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The URL a fetch call asked for. */
const urlOf = (input: Parameters<typeof fetch>[0]) =>
  new URL(input instanceof Request ? input.url : input);

describe("prefetchAllClientsDashboard", () => {
  it("reads the all-clients board, growth and learnings at once, under their hooks' keys", async () => {
    const queryClient = new QueryClient();
    prefetchAllClientsDashboard(queryClient);

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const paths = fetchMock.mock.calls.map(([input]) => {
      const url = urlOf(input);
      return `${url.pathname}${url.search}`;
    });
    expect(paths.sort()).toEqual([
      "/v1/dashboard/growth",
      "/v1/dashboard/learnings",
      "/v1/dashboard/pipeline",
    ]);
    for (const queryKey of [
      queryKeys.dashboard.pipeline({}),
      queryKeys.dashboard.growth({}),
      queryKeys.dashboard.learnings({}),
    ]) {
      expect(queryClient.getQueryState(queryKey)?.fetchStatus, JSON.stringify(queryKey)).toBe(
        "fetching",
      );
    }
  });

  it("leaves fresh data alone", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
    queryClient.setQueryData(queryKeys.dashboard.pipeline({}), {
      columns: [],
      total: 0,
      needsAttention: 0,
    });
    prefetchAllClientsDashboard(queryClient);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const paths = fetchMock.mock.calls.map(([input]) => urlOf(input).pathname);
    expect(paths).not.toContain("/v1/dashboard/pipeline");
  });
});
