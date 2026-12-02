import { t, tPlural } from "@/i18n";
import type { ClientCounts } from "@enmo/shared";
import type { RailCount } from "@/components/clients/ClientRail";

/**
 * The number beside a client in the Lab's client column: what its Assets and Footage tabs hold.
 * The shelf keeps every upload kind (voice notes, brand files, references), so its files are
 * named by the shelf, not called footage.
 */
export function labCount(counts: Pick<ClientCounts, "takes" | "uploads">): RailCount {
  const takes = tPlural(counts.takes, { one: "{count} take", other: "{count} takes" });
  const files = tPlural(counts.uploads, {
    one: "{count} file on the Footage shelf",
    other: "{count} files on the Footage shelf",
  });
  return {
    value: counts.takes + counts.uploads,
    label: t("{takes} and {files}", { takes, files }),
  };
}
