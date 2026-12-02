"use client";

import { t } from "@/i18n";
import { useEffect, useId, useRef, useState } from "react";
import { cx } from "@/components/ui/cx";
import { useTeamDirectory } from "@/hooks/useTeam";
import { useSession } from "@/lib/auth";
import { whatsappHref } from "@/lib/whatsapp";
import { WhatsAppIcon } from "./WhatsAppLink";

/*
 * Passes something on to a teammate over WhatsApp: a small button that lists the team (those with a
 * saved number first) and opens WhatsApp on the chosen person's chat with `message(person)` typed
 * in. "Someone else" lets WhatsApp ask which chat. Used where there is no one person it is for, like
 * a notification in the bell.
 */
export function WhatsAppPicker({
  message,
  what,
  className,
}: {
  message: (to: { name: string } | null) => string;
  /** What is being passed on, for the button's label: "Render failed, Reel 3". */
  what: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const { user: me } = useSession();
  const team = useTeamDirectory({ enabled: open });
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const people = (team.data ?? [])
    .filter((member) => member.isActive && member.id !== me.id)
    .sort(
      (a, b) => Number(b.phone !== "") - Number(a.phone !== "") || a.name.localeCompare(b.name),
    );

  const item =
    "flex w-full items-center justify-between gap-3 px-3 py-2 text-start text-[13px] text-paper transition-colors hover:bg-paper/[0.06]";

  return (
    <div ref={root} className={cx("relative flex-none", className)}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t("Send on WhatsApp: {what}", { what })}
        title={t("Send on WhatsApp")}
        className="flex size-9 items-center justify-center rounded-lg transition-colors hover:bg-paper/[0.06]"
      >
        <WhatsAppIcon className="size-4" />
      </button>
      {open ? (
        <div
          id={menuId}
          className="animate-fade-in absolute top-9 end-0 z-50 w-60 overflow-hidden rounded-xl border border-line bg-panel py-1 shadow-[0_16px_40px_-16px_rgb(0_0_0/0.4)]"
        >
          <p className="px-3 pt-1.5 pb-1 text-xs font-medium text-steel">
            {t("Send on WhatsApp to")}
          </p>
          <div className="max-h-64 overflow-y-auto">
            {team.isPending ? (
              <p className="px-3 py-2 text-xs text-steel">{t("Loading the team…")}</p>
            ) : null}
            {people.map((person) => (
              <a
                key={person.id}
                href={whatsappHref(person.phone, message(person))}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className={item}
              >
                <span className="truncate">{person.name}</span>
                <span className="flex-none text-[11px] text-steel">
                  {person.phone ? "" : t("no number")}
                </span>
              </a>
            ))}
          </div>
          <a
            href={whatsappHref(null, message(null))}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className={cx(item, "border-t border-line text-steel")}
          >
            {t("Someone else (choose in WhatsApp)")}
          </a>
        </div>
      ) : null}
    </div>
  );
}
