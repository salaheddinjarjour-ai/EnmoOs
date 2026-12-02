import { isArabic } from "@/i18n";

/**
 * "a, b, c" (tList is for "a, b and c"). The comma is the list's own: English keywords or names in the
 * Arabic app are still an English list, and an Arabic comma between them would turn them over.
 */
export const commaList = (items: readonly string[]): string =>
  items.join(isArabic() && items.some((item) => /[؀-ۿ]/.test(item)) ? "، " : ", ");
