import { richPlural } from "@/i18n";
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
      {campaigns === 1
        ? richPlural(
            posts,
            {
              one: "{client} · {campaigns} campaign · {count} deliverable",
              other: "{client} · {campaigns} campaign · {count} deliverables",
            },
            { client: <Name>{client.name}</Name>, campaigns },
          )
        : richPlural(
            posts,
            {
              one: "{client} · {campaigns} campaigns · {count} deliverable",
              other: "{client} · {campaigns} campaigns · {count} deliverables",
            },
            { client: <Name>{client.name}</Name>, campaigns },
          )}
    </>
  );
}
