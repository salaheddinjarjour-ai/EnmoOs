"use client";

import { t } from "@/i18n";
import { ROLE_LABEL } from "@/i18n/shared";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import Link from "next/link";
import { ChangePasswordDialog } from "@/components/auth/ChangePasswordDialog";
import { DeleteAccountDialog } from "@/components/auth/DeleteAccountDialog";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { WhatsAppNumberField } from "@/components/whatsapp/WhatsAppNumberField";
import { Badge } from "@/components/ui/Badge";
import { cx } from "@/components/ui/cx";
import { NavIcon } from "@/components/ui/NavIcon";
import { OTHER_LANGUAGE } from "@/i18n/LanguageSwitch";
import { useLogout, useSession, useSetLanguage } from "@/lib/auth";
import { visibleNavItems } from "@/lib/nav";
import { applyTheme } from "@/lib/theme";
import { useTheme } from "@/lib/use-theme";

const LATIN = /\p{Script=Latin}/u;

const MENU_ITEM_BASE =
  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm pointer-coarse:min-h-11 transition-colors duration-200 focus-visible:outline-none";
const MENU_ITEM_CLASS = `${MENU_ITEM_BASE} text-paper/90 hover:bg-raised hover:text-paper focus-visible:bg-raised`;
/** Deleting the account is red, so it reads as nothing like the items around it. */
const DANGER_ITEM_CLASS = `${MENU_ITEM_BASE} text-red-300 hover:bg-red-500/10 hover:text-red-200 focus-visible:bg-red-500/10 focus-visible:text-red-200`;

/**
 * "Sara Haddad" → "SH". Words without a letter ("-", "&") are skipped, and only words in the first
 * word's script count, so "ENMO - إنمو" gives "E" rather than mixing scripts.
 */
export function initials(name: string): string {
  const lettered = name
    .trim()
    .split(/\s+/)
    .filter((word) => /\p{L}/u.test(word));
  const latin = lettered[0] !== undefined && LATIN.test(lettered[0]);
  const parts = lettered.filter((word) => LATIN.test(word) === latin);
  const letters = parts.length > 1 ? [parts[0], parts.at(-1)] : [parts[0]];
  return letters
    .map((part) => part?.[0] ?? "")
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

/**
 * Account button in the top bar: who is signed in, change password, delete the account, the privacy
 * policy, sign out. On a phone (`compact`) it is the initials alone, and the menu also holds the
 * appearance switch, which has no room in the header there.
 */
export function UserMenu({ compact = false }: { compact?: boolean }) {
  const { user, capabilities } = useSession();
  // Admin is not a pill in the top bar; it is here, for those who hold users.manage.
  const systemItems = visibleNavItems(capabilities).filter((item) => item.placement === "menu");
  const logout = useLogout();
  const dark = useTheme() === "dark";
  const language = useSetLanguage();
  const other = OTHER_LANGUAGE();
  const [open, setOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [editingWhatsApp, setEditingWhatsApp] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonId = useId();
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function onMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const index = items.findIndex((item) => item === document.activeElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    items.at((index + step) % items.length)?.focus();
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        id={buttonId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={t("Account menu")}
        onClick={() => setOpen((value) => !value)}
        className={cx(
          "flex items-center gap-2 rounded-full text-sm transition duration-200 ease-enmo",
          compact
            ? "size-11 justify-center"
            : "h-9 border border-line-strong bg-raised py-1 pe-2.5 ps-1 hover:border-paper/25",
          open && !compact && "border-paper/25",
        )}
      >
        <span
          aria-hidden
          className={cx(
            "flex items-center justify-center rounded-full bg-enmo-soft text-xs font-semibold tabular-nums text-enmo",
            compact ? "size-8" : "size-7",
          )}
        >
          {initials(user.name) || "·"}
        </span>
        <span
          dir="auto"
          className="hidden max-w-40 truncate text-paper/90 2xl:inline text-app-start"
        >
          {user.name}
        </span>
        <svg
          aria-hidden
          viewBox="0 0 16 16"
          className={cx("size-3 text-steel", compact && "hidden")}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>

      {open ? (
        <div className="absolute top-11 end-0 z-40 w-64 translate-y-0 overflow-hidden rounded-2xl border border-line-strong bg-panel opacity-100 shadow-[0_24px_60px_-24px_rgb(7_10_8/0.6)] transition-[opacity,translate] duration-200 ease-enmo starting:-translate-y-1 starting:opacity-0">
          <div className="flex flex-col gap-2 border-b border-line px-4 py-3.5">
            <div className="flex flex-col">
              <span dir="auto" className="truncate text-sm text-paper text-app-start">
                {user.name}
              </span>
              <span className="truncate tabular-nums text-xs text-steel">{user.email}</span>
            </div>
            <Badge tone="muted" className="self-start">
              {ROLE_LABEL[user.role]}
            </Badge>
          </div>
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-labelledby={buttonId}
            onKeyDown={onMenuKeyDown}
            className="flex flex-col p-1.5"
          >
            {systemItems.length > 0 ? (
              <>
                <p
                  role="presentation"
                  className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-steel"
                >
                  {t("System")}
                </p>
                {systemItems.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => setOpen(false)}
                    className={MENU_ITEM_CLASS}
                  >
                    <NavIcon name={item.icon} className="size-4 text-steel" />
                    {item.label}
                  </Link>
                ))}
                <div role="separator" className="my-1 h-px bg-line" />
              </>
            ) : null}
            {compact ? (
              <MenuItem
                onSelect={() => {
                  setOpen(false);
                  applyTheme(dark ? "light" : "dark");
                }}
              >
                {dark ? t("Use light appearance") : t("Use dark appearance")}
              </MenuItem>
            ) : null}
            <MenuItem
              disabled={language.isPending}
              onSelect={() => {
                setOpen(false);
                language.mutate(other.locale);
              }}
            >
              {other.name}
            </MenuItem>
            <MenuItem
              onSelect={() => {
                setOpen(false);
                setChangingPassword(true);
              }}
            >
              {t("Change password")}
            </MenuItem>
            <MenuItem
              danger
              onSelect={() => {
                setOpen(false);
                setDeletingAccount(true);
              }}
            >
              {t("Delete my account")}
            </MenuItem>
            <MenuItem
              onSelect={() => {
                setOpen(false);
                setEditingWhatsApp(true);
              }}
            >
              {t("WhatsApp number")}
            </MenuItem>
            <Link
              href="/privacy"
              role="menuitem"
              tabIndex={-1}
              onClick={() => setOpen(false)}
              className={MENU_ITEM_CLASS}
            >
              {t("Privacy policy")}
            </Link>
            <MenuItem onSelect={() => logout.mutate()} disabled={logout.isPending}>
              {logout.isPending ? t("Signing out…") : t("Sign out")}
            </MenuItem>
          </div>
        </div>
      ) : null}

      <ChangePasswordDialog open={changingPassword} onClose={() => setChangingPassword(false)} />
      <DeleteAccountDialog open={deletingAccount} onClose={() => setDeletingAccount(false)} />
      <Dialog
        open={editingWhatsApp}
        onClose={() => setEditingWhatsApp(false)}
        title={t("Your WhatsApp number")}
        description={t(
          "Teammates use it to send you tasks and notifications on WhatsApp. Only the team sees it.",
        )}
      >
        <WhatsAppNumberField
          userId={user.id}
          phone={user.phone}
          hint={t("With the country code. Saved when you leave the field or press Enter.")}
        />
        <DialogActions>
          <Button variant="secondary" onClick={() => setEditingWhatsApp(false)}>
            {t("Done")}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}

function MenuItem({
  onSelect,
  disabled,
  danger = false,
  children,
}: {
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: string;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      disabled={disabled}
      onClick={onSelect}
      className={cx(danger ? DANGER_ITEM_CLASS : MENU_ITEM_CLASS, "text-start disabled:opacity-50")}
    >
      {children}
    </button>
  );
}
