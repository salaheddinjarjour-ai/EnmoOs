"use client";

import { t } from "@/i18n";
import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/Logo";
import { intlLocale } from "@/i18n";
import { LanguageSwitch } from "@/i18n/LanguageSwitch";

/** Where people write to ENMO: on the privacy policy, the support page and the App Store page. */
export const CONTACT_EMAIL = "info@enmo.marketing";

/**
 * The public pages anyone can open without signing in, the privacy policy and support (App Store
 * Connect links to both): one readable column, in the visitor's language, with the way back.
 */
export function LegalLayout({
  title,
  updated,
  children,
}: {
  title: string;
  /** The day the text last changed, as YYYY-MM-DD. */
  updated?: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-dvh bg-void px-5 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-8">
      <div className="mx-auto flex max-w-2xl flex-col gap-10">
        <Link href="/" className="self-start" aria-label={t("ENMO OS home")}>
          <Logo className="text-[22px] text-paper" />
        </Link>
        <article className="flex flex-col gap-8">
          <header className="flex flex-col gap-2">
            <h1 className="font-display text-3xl font-medium tracking-tight text-paper">{title}</h1>
            {updated ? (
              <p className="text-sm text-steel">
                {t("Last updated {date}", {
                  date: new Intl.DateTimeFormat(intlLocale(), { dateStyle: "long" }).format(
                    new Date(`${updated}T12:00:00Z`),
                  ),
                })}
              </p>
            ) : null}
          </header>
          {children}
        </article>
        <footer className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-6 text-sm text-steel">
          <Link href="/privacy" className="hover:text-paper">
            {t("Privacy policy")}
          </Link>
          <Link href="/support" className="hover:text-paper">
            {t("Support")}
          </Link>
          <Link href="/login" className="hover:text-paper">
            {t("Sign in")}
          </Link>
          <LanguageSwitch className="-mx-2.5 ms-auto" />
        </footer>
      </div>
    </main>
  );
}

/** One part of the page: its heading, then its paragraphs and lists. */
export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 text-[15px] leading-relaxed text-steel">
      <h2 className="font-display text-lg font-medium text-paper">{title}</h2>
      {children}
    </section>
  );
}

export function LegalList({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-2 ps-5 marker:text-line">{children}</ul>;
}

/** The address to write to, as a link that opens the mail app. */
export function ContactLink() {
  return (
    <a
      href={`mailto:${CONTACT_EMAIL}`}
      dir="ltr"
      className="font-medium text-paper underline underline-offset-4 hover:text-enmo"
    >
      {CONTACT_EMAIL}
    </a>
  );
}
