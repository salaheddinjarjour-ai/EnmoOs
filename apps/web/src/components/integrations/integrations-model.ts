import { t, tMessage, tPlural } from "@/i18n";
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
  return status === "partial" ? t("Partly set") : t("Not set##integration");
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
  return optionalPresent > 0
    ? tPlural(
        required.length,
        {
          one: "{present} of {count} setting present, plus {optional} optional",
          other: "{present} of {count} settings present, plus {optional} optional",
        },
        { present, optional: optionalPresent },
      )
    : tPlural(
        required.length,
        {
          one: "{present} of {count} setting present",
          other: "{present} of {count} settings present",
        },
        { present },
      );
}

export function settingMark(setting: IntegrationSettingDto): string {
  if (setting.set) return t("Set##setting");
  return setting.optional ? t("Not set (optional)") : t("Missing");
}

export interface IntegrationGroupView {
  /** The group's name, in the app's language. */
  group: IntegrationGroup;
  items: IntegrationDto[];
}

/** The services under their groups in the catalogue's group order; a group with none is left out. */
export function groupIntegrations(items: readonly IntegrationDto[]): IntegrationGroupView[] {
  return INTEGRATION_GROUPS.map((group) => ({
    group,
    // The API names the group in English; the catalogue here is already in the app's language.
    items: items.filter((item) => tMessage(item.group) === group),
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
