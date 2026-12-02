import { rich, t } from "@/i18n";
import type { PublicLinkHeader } from "@enmo/shared";
import type { ReactNode } from "react";
import { UserText } from "@/components/ui/UserText";
import { LanguageSwitch } from "@/i18n/LanguageSwitch";
import { formatDate } from "@/components/ui/time";

/*
 * The frame of every page a client opens from a share link (Phase 2, Step A): /review/<token>,
 * /report/<token> and /contract/<token>. No sidebar, no sign-in, nothing about the team or other
 * clients: the client's own name and logo at the top, the content, and a line saying whose link
 * this is and until when it works. Each unit renders its content inside it.
 */

export function PublicShell({
  header,
  title,
  children,
}: {
  /** From the public API's answer; null while it loads. */
  header: PublicLinkHeader | null;
  /** The page's one heading: "Posts to review", "March report", "Service agreement". */
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-void text-paper">
      <header className="border-b border-line bg-panel pt-[var(--safe-top)]">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-3">
            {header?.clientLogoUrl ? (
              // A client's logo lives on its own host; next/image would need every host allowed.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={header.clientLogoUrl}
                alt=""
                className="size-9 flex-none rounded-lg border border-line object-contain"
              />
            ) : null}
            <span className="truncate text-[15px] font-medium text-paper">
              {header?.clientName ?? ""}
            </span>
          </div>
          <span className="flex flex-none items-center gap-1">
            <span className="flex-none text-xs text-steel">{t("Prepared by ENMO")}</span>
            <LanguageSwitch className="-me-2 print:hidden" />
          </span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-5 sm:py-8">
        <h1 className="mb-4 font-display text-2xl font-medium tracking-tight text-balance text-paper sm:mb-6 sm:text-3xl">
          {title}
        </h1>
        {children}
      </main>
      {header ? (
        <footer className="border-t border-line print:hidden">
          <p className="mx-auto w-full max-w-3xl px-4 pt-4 pb-[calc(1rem+var(--safe-bottom))] text-xs text-steel sm:px-5">
            {rich(
              "This private link was made for {clientName} and works until {date}. Please don't forward it.",
              {
                clientName: <UserText>{header.clientName}</UserText>,
                date: formatDate(header.expiresAt),
              },
            )}
          </p>
        </footer>
      ) : null}
    </div>
  );
}

/** What a client sees when a link is unknown, expired or revoked: one message for all three. */
export function PublicLinkInvalid() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-void px-5 text-paper">
      <div className="flex max-w-md flex-col gap-3 text-center">
        <h1 className="font-display text-2xl font-medium tracking-tight">
          {t("This link is no longer valid.")}
        </h1>
        <p className="text-sm leading-relaxed text-steel">
          {t("It may have expired or been replaced. Ask your contact at ENMO for a new one.")}
        </p>
      </div>
    </div>
  );
}

/** While the public API answers. */
export function PublicLinkLoading() {
  return (
    <div
      role="status"
      aria-label={t("Loading")}
      className="flex min-h-dvh items-center justify-center bg-void"
    >
      <span className="size-6 animate-spin rounded-full border-2 border-line border-t-paper" />
    </div>
  );
}
