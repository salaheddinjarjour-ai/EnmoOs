import { t } from "@/i18n";

/*
 * The Visual style tab's colour boxes: what is typed becomes the colour only once it is six hex
 * digits; until then the box says what it is waiting for instead of dropping the text silently.
 */

const HEX = /^#?([0-9a-f]{6})$/i;

/** The colour in what was typed ("c8a165", "#C8A165"), as "#C8A165"; null while it isn't one. */
export function parseHex(typed: string): string | null {
  const digits = HEX.exec(typed.trim())?.[1];
  return digits ? `#${digits.toUpperCase()}` : null;
}

/** What is wrong with the text in a colour box, or null while it is empty or a colour. */
export function hexTypingError(typed: string): string | null {
  const text = typed.trim();
  if (text === "" || HEX.test(text)) return null;
  return t("Use a hex colour: # and six digits, like #C8A165.");
}
