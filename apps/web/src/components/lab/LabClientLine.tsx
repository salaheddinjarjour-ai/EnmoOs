import type { ClientCounts } from "@enmo/shared";
import { Name } from "@/components/ui/Name";

/** The Lab header's line for the picked client: "Barada Pack · 2 campaigns · 14 deliverables". */
export function LabClientLine({
  client,
}: {
  client: { name: string; counts: Pick<ClientCounts, "campaigns" | "posts"> };
}) {
  const { campaigns, posts } = client.counts;
  return (
    <>
      <Name>{client.name}</Name> · {campaigns} {campaigns === 1 ? "campaign" : "campaigns"} ·{" "}
      {posts} {posts === 1 ? "deliverable" : "deliverables"}
    </>
  );
}
