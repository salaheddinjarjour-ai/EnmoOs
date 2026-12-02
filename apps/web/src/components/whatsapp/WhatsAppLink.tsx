"use client";

import { t } from "@/i18n";
import type { ReactNode } from "react";
import { buttonClasses, type ButtonSize, type ButtonVariant } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { whatsappHref } from "@/lib/whatsapp";

/*
 * "Send on WhatsApp": a link that opens WhatsApp on a chat with the person, the message already
 * typed (lib/whatsapp.ts). Without a saved number WhatsApp asks which chat, and the button says so.
 */

export function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className={cx("size-3.5 flex-none text-[#25D366]", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2.5 13.5 3.3 11A5.75 5.75 0 1 1 5.2 12.8z" />
      <path d="M6 6.2c.2 1.6 1.7 3.2 3.6 3.7l.8-.8-1-.6-.5.5c-.7-.3-1.3-.9-1.6-1.6l.5-.5-.6-1z" />
    </svg>
  );
}

export function WhatsAppLink({
  phone,
  text,
  name,
  children,
  variant = "secondary",
  size = "sm",
  className,
}: {
  phone: string | null | undefined;
  text: string;
  /** Whom it goes to, for the hover text. */
  name?: string;
  children?: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  const title = phone
    ? name
      ? t("Open WhatsApp on a chat with {name}, the message typed in", { name })
      : t("Open WhatsApp on a chat with them, the message typed in")
    : name
      ? t("No WhatsApp number saved for {name}: WhatsApp will ask which chat", { name })
      : t("No WhatsApp number saved: WhatsApp will ask which chat");
  return (
    <a
      href={whatsappHref(phone, text)}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      className={buttonClasses(variant, size, className)}
    >
      <WhatsAppIcon />
      {children ?? t("WhatsApp")}
    </a>
  );
}
