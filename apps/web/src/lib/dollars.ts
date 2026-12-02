import { isArabic } from "@/i18n";

/** "$4.45", the same in both languages: Arabic's own way of writing it ("4.45 US$") is nobody's here. */
export function dollars(amount: number, decimals = 2): string {
  const text = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: decimals,
  }).format(amount);
  // Kept apart from the Arabic around it, which would move the sign to the other side.
  return isArabic() ? `\u2066${text}\u2069` : text;
}
