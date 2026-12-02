import { useEffect, type RefObject } from "react";
import { isArabic, t } from "@/i18n";

/*
 * Remotion's player names its own buttons, in English, and takes no other names. In the Arabic app
 * they are renamed on the page, again each time the player changes one (Play becomes Pause).
 */

const LABELS: Readonly<Record<string, string>> = {
  "Play video": t("Play video"),
  "Pause video": t("Pause video"),
  "Mute sound": t("Mute sound"),
  "Unmute sound": t("Unmute sound"),
  "Change volume": t("Change volume"),
  "Enter Fullscreen": t("Enter Fullscreen"),
  "Exit fullscreen": t("Exit fullscreen"),
};
const NAMES = ["aria-label", "title"] as const;

export function usePlayerLabels(box: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const player = box.current;
    if (!player || !isArabic()) return;
    const rename = () => {
      for (const element of player.querySelectorAll("[aria-label], [title]")) {
        for (const name of NAMES) {
          const label = LABELS[element.getAttribute(name) ?? ""];
          if (label) element.setAttribute(name, label);
        }
      }
    };
    rename();
    const observer = new MutationObserver(rename);
    observer.observe(player, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [...NAMES],
    });
    return () => observer.disconnect();
  }, [box]);
}
