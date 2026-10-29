import type { ClientCounts } from "@enmo/shared";
import type { RailCount } from "@/components/clients/ClientRail";

/**
 * The number beside a client in the Lab's client column: what its Assets and Footage tabs hold.
 * The shelf keeps every upload kind (voice notes, brand files, references), so its files are
 * named by the shelf, not called footage.
 */
export function labCount(counts: Pick<ClientCounts, "takes" | "uploads">): RailCount {
  const takes = `${counts.takes} ${counts.takes === 1 ? "take" : "takes"}`;
  const files = `${counts.uploads} ${counts.uploads === 1 ? "file" : "files"} on the Footage shelf`;
  return { value: counts.takes + counts.uploads, label: `${takes} and ${files}` };
}
