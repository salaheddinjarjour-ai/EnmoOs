"use client";

import { t } from "@/i18n";
import { useSyncExternalStore, type ReactNode } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { useSession } from "@/lib/auth";
import { NAV_CHORD_LEADER, visibleNavItems } from "@/lib/nav";

/*
 * Every keyboard shortcut, on one sheet, opened with "?" (operator review, 25 Oct). The "G then a
 * letter" chords have worked since the style refresh but were only ever shown in a nav pill's
 * tooltip, after half a second of hovering, so almost nobody found them.
 */

// The modifier's name is the one thing here that depends on the machine. Read through
// useSyncExternalStore (never changes, so nothing to subscribe to) so the server renders "Ctrl"
// and the browser corrects it without a second render pass.
const keepStill = () => () => {};
const macNow = () => /Mac|iPhone|iPad/.test(navigator.userAgent);
const macOnServer = () => false;

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { capabilities } = useSession();
  const onMac = useSyncExternalStore(keepStill, macNow, macOnServer);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={t("Keyboard shortcuts")}
      description={t("They work anywhere except while you are typing.")}
    >
      <dl className="flex flex-col gap-1">
        <Row keys={[onMac ? "⌘" : t("Ctrl"), "K"]}>{t("Jump to a client or a screen")}</Row>
        <Row keys={["?"]}>{t("This list")}</Row>
      </dl>
      <h3 className="mt-5 mb-1 px-3 text-xs font-semibold tracking-wide text-steel uppercase">
        {t("Go to a screen")}
      </h3>
      <dl className="flex flex-col gap-1">
        {visibleNavItems(capabilities).map((item) => (
          <Row key={item.href} keys={[NAV_CHORD_LEADER.toUpperCase(), item.shortcut.toUpperCase()]}>
            {item.label}
          </Row>
        ))}
      </dl>
      <p className="mt-4 px-1 text-sm leading-relaxed text-steel">
        {t(
          "A screen that works on one client opens on the client you are on, so G then L takes Barada Pack’s brief to Barada Pack’s calendar.",
        )}
      </p>
    </Dialog>
  );
}

function Row({ keys, children }: { keys: readonly string[]; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg px-3 py-1.5">
      <dt className="text-sm text-paper">{children}</dt>
      <dd className="flex flex-none items-center gap-1">
        {keys.map((key, index) => (
          <kbd
            key={`${key}-${index}`}
            className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-md border border-line-strong bg-raised px-1.5 text-xs leading-none font-medium text-steel"
          >
            {key}
          </kbd>
        ))}
      </dd>
    </div>
  );
}
