"use client";

import { cx } from "@/components/ui/cx";
import { isArabic, type Locale } from "./index";
import { switchLanguage } from "./language";

/** The other language, written in itself: whoever needs it can read it. */
export const OTHER_LANGUAGE = (): { locale: Locale; name: string } =>
  isArabic() ? { locale: "en", name: "English" } : { locale: "ar", name: "العربية" };

/** A small button that shows the page in the other language (sign-in and the clients' pages). */
export function LanguageSwitch({ className }: { className?: string }) {
  const other = OTHER_LANGUAGE();
  return (
    <button
      type="button"
      lang={other.locale}
      onClick={() => switchLanguage(other.locale)}
      className={cx(
        "inline-flex min-h-9 items-center rounded-lg px-2.5 text-[13px] font-medium text-steel transition-colors duration-200 hover:text-paper pointer-coarse:min-h-11",
        className,
      )}
    >
      {other.name}
    </button>
  );
}
