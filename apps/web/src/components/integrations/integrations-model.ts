import { t, tPlural } from "@/i18n";
import type {
  IntegrationDto,
  IntegrationGroup,
  IntegrationSettingDto,
  IntegrationStage,
  IntegrationStatus,
} from "@enmo/shared";
import { INTEGRATION_GROUPS } from "@/i18n/shared";
import type { BadgeTone } from "@/components/ui/Badge";

/*
 * The words and groupings on the Integrations screen. A reserved service has no adapter yet, so
 * having its keys present is "Keys set", not "Connected": nothing is connected until something
 * calls it.
 */

export function statusLabel(status: IntegrationStatus, stage: IntegrationStage): string {
  if (status === "connected") return stage === "live" ? t("Connected") : t("Keys set");
  return status === "partial" ? t("Partly set") : t("Not set");
}

export function statusTone(status: IntegrationStatus, stage: IntegrationStage): BadgeTone {
  if (status === "connected") return stage === "live" ? "positive" : "neutral";
  return status === "partial" ? "warning" : "muted";
}

/** "Reserved" marks a place with nothing behind it yet; a live service carries no such mark. */
export function stageLabel(stage: IntegrationStage): string | null {
  return stage === "reserved" ? t("Reserved") : null;
}

/** "2 of 4 settings present", counting the ones the service needs (optional ones are extra). */
export function settingsSummary(settings: readonly IntegrationSettingDto[]): string {
  const required = settings.filter((setting) => !setting.optional);
  const present = required.filter((setting) => setting.set).length;
  const optionalPresent = settings.filter((setting) => setting.optional && setting.set).length;
  const base = tPlural(
    required.length,
    { one: "{present} of {count} setting present", other: "{present} of {count} settings present" },
    { present },
  );
  return optionalPresent > 0
    ? t("{base}, plus {optionalPresent} optional", { base, optionalPresent })
    : base;
}

export function settingMark(setting: IntegrationSettingDto): string {
  if (setting.set) return t("Set");
  return setting.optional ? t("Not set (optional)") : t("Missing");
}

export interface IntegrationGroupView {
  group: IntegrationGroup;
  items: IntegrationDto[];
}

/** The services under their groups in the catalogue's group order; a group with none is left out. */
export function groupIntegrations(items: readonly IntegrationDto[]): IntegrationGroupView[] {
  return INTEGRATION_GROUPS.map((group) => ({
    group,
    items: items.filter((item) => item.group === group),
  })).filter((view) => view.items.length > 0);
}

/** The line above the groups: how many live services are connected and how many places wait. */
export function overviewLine(items: readonly IntegrationDto[]): string {
  const live = items.filter((item) => item.stage === "live");
  const connected = live.filter((item) => item.status === "connected").length;
  const reserved = items.filter((item) => item.stage === "reserved").length;
  return t("{connected} of {count} live services connected · {reserved} more reserved for later", {
    connected,
    count: live.length,
    reserved,
  });
}

/** "3 of 12 clients have this", for a per-client id. */
export function clientFillText(filled: number, total: number): string {
  if (total === 0) return t("No clients yet");
  return tPlural(
    total,
    { one: "{filled} of {count} client has this", other: "{filled} of {count} clients have this" },
    { filled },
  );
}
