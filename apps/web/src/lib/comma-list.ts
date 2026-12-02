import { t } from "@/i18n";

/**
 * "a, b, c", with the app language's own comma (tList is for "a, b and c"). The Arabic one carries a
 * right-to-left mark, so a list of Latin names still reads from the right.
 */
export const commaList = (items: readonly string[]): string => items.join(t(", ##list"));
