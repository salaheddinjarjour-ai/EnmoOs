import type { ReactNode } from "react";
import { Logo } from "@/components/brand/Logo";
import { LanguageSwitch } from "@/i18n/LanguageSwitch";

/* The frame shared by /login and /invite/[token]: the wordmark, then the form panel, centred. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-void px-4 py-10 sm:gap-10 sm:px-6 sm:py-14">
      <Logo className="text-[26px] text-paper" />
      <div className="w-full max-w-sm translate-y-0 opacity-100 transition-[opacity,translate] duration-300 ease-enmo starting:translate-y-3 starting:opacity-0">
        {children}
      </div>
      <LanguageSwitch />
    </main>
  );
}

/** The form card on the right-hand side. */
export function AuthPanel({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-6 sm:p-8">
      <div className="mb-7 flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium tracking-tight text-paper">{title}</h1>
        {description ? (
          <div className="text-sm leading-relaxed text-steel">{description}</div>
        ) : null}
      </div>
      {children}
    </div>
  );
}
