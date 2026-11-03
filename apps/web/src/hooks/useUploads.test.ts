import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { queryKeys } from "./query-keys";
import { uploadsChanged } from "./useUploads";

describe("uploadsChanged", () => {
  it("makes the shelf and the client list stale, since the Lab counts the shelf's files", async () => {
    const queryClient = new QueryClient();
    const shelf = ["uploads", "list", { clientId: "cl1" }];
    const clients = queryKeys.clients.list(false);
    queryClient.setQueryData(shelf, { items: [] });
    queryClient.setQueryData(clients, { items: [] });

    await uploadsChanged(queryClient);

    expect(queryClient.getQueryState(shelf)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(clients)?.isInvalidated).toBe(true);
  });
});
