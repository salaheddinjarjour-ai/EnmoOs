import { t } from "@/i18n";

/*
 * A time zone as people say it. English has always shown the zone's own id ("Asia/Riyadh"); Arabic
 * names the city, which is what the sentence around it wants ("بتوقيت الرياض"). A zone not listed
 * here shows its id in both.
 */

const CITY: Readonly<Record<string, string>> = {
  "Africa/Algiers": t("Africa/Algiers"),
  "Africa/Cairo": t("Africa/Cairo"),
  "Africa/Casablanca": t("Africa/Casablanca"),
  "Africa/Khartoum": t("Africa/Khartoum"),
  "Africa/Tripoli": t("Africa/Tripoli"),
  "Africa/Tunis": t("Africa/Tunis"),
  "America/New_York": t("America/New_York"),
  "Asia/Aden": t("Asia/Aden"),
  "Asia/Amman": t("Asia/Amman"),
  "Asia/Baghdad": t("Asia/Baghdad"),
  "Asia/Bahrain": t("Asia/Bahrain"),
  "Asia/Beirut": t("Asia/Beirut"),
  "Asia/Damascus": t("Asia/Damascus"),
  "Asia/Dubai": t("Asia/Dubai"),
  "Asia/Gaza": t("Asia/Gaza"),
  "Asia/Hebron": t("Asia/Hebron"),
  "Asia/Jerusalem": t("Asia/Jerusalem"),
  "Asia/Kuwait": t("Asia/Kuwait"),
  "Asia/Muscat": t("Asia/Muscat"),
  "Asia/Qatar": t("Asia/Qatar"),
  "Asia/Riyadh": t("Asia/Riyadh"),
  "Europe/Berlin": t("Europe/Berlin"),
  "Europe/Istanbul": t("Europe/Istanbul"),
  "Europe/London": t("Europe/London"),
  "Europe/Paris": t("Europe/Paris"),
};

export const zoneName = (zone: string): string => CITY[zone] ?? zone;

/** In a list of every zone: the id, found by typing it, with the city in front where it is known. */
export function zoneOption(zone: string): string {
  const id = zone.replaceAll("_", " ");
  const city = zoneName(zone);
  return city === zone ? id : t("{city} ({zone})##time-zone", { city, zone: id });
}
