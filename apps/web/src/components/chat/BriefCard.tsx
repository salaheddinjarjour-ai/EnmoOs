import { t, tPlural } from "@/i18n";
import type { ChatMessagePayload, PostMixItem } from "@enmo/shared";
import type { ReactNode } from "react";
import { formatCalendarRange } from "@/components/post/format";
import { PlatformChips } from "@/components/post/PlatformChips";
import { UserText } from "@/components/ui/UserText";
import type { CountText } from "./plan-model";

/*
 * The locked brief, read back (manager.intake's brief branch). Assumptions are the gaps the
 * Manager filled itself rather than asking a second question, so they are called out.
 */

const TYPE_COUNT: Readonly<Record<PostMixItem["type"], CountText>> = {
  REEL: (count) => tPlural(count, { one: "{count} reel", other: "{count} reels" }),
  TIKTOK: (count) => tPlural(count, { one: "{count} TikTok", other: "{count} TikToks" }),
  CAROUSEL: (count) => tPlural(count, { one: "{count} carousel", other: "{count} carousels" }),
  STATIC: (count) => tPlural(count, { one: "{count} static", other: "{count} statics" }),
  STORY: (count) => tPlural(count, { one: "{count} story", other: "{count} stories" }),
};

export function formatPostMix(mix: readonly PostMixItem[]): string {
  return mix.map((item) => TYPE_COUNT[item.type](item.count)).join(" · ");
}

export function BriefCard({ payload }: { payload: ChatMessagePayload<"BRIEF"> }) {
  const { brief } = payload;
  return (
    <section
      aria-label={t("Brief")}
      className="flex flex-col gap-4 rounded-xl border border-line bg-panel px-5 py-4"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="font-display text-lg font-medium tracking-tight text-paper">
          <UserText>{brief.title}</UserText>
        </h3>
        <span className="text-xs text-steel font-medium">
          {formatCalendarRange(brief.window.start, brief.window.end)}
        </span>
      </header>
      <p className="text-sm leading-relaxed text-paper/85">
        <UserText>{brief.objective}</UserText>
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <span className="tabular-nums text-xs text-paper">
          {tPlural(brief.postCount, { one: "{count} post", other: "{count} posts" })}
        </span>
        <span className="tabular-nums text-xs text-steel">{formatPostMix(brief.postMix)}</span>
        <PlatformChips platforms={brief.platforms} />
      </div>
      <details className="group text-sm">
        <summary className="cursor-pointer text-xs font-medium text-steel hover:text-paper">
          {t("Details and what we assumed")}
        </summary>
        <div className="mt-3 flex flex-col gap-4">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            {brief.productFocus ? (
              <Row term={t("Focus")}>
                <UserText>{brief.productFocus}</UserText>
              </Row>
            ) : null}
            {brief.audience ? (
              <Row term={t("Audience")}>
                <UserText>{brief.audience}</UserText>
              </Row>
            ) : null}
            {brief.cadenceNotes ? (
              <Row term={t("Cadence")}>
                <UserText>{brief.cadenceNotes}</UserText>
              </Row>
            ) : null}
            {brief.keyMessages.length > 0 ? (
              <Row term={t("Main points")}>
                <ul className="flex flex-col gap-1">
                  {brief.keyMessages.map((line) => (
                    <li key={line}>
                      <UserText>{line}</UserText>
                    </li>
                  ))}
                </ul>
              </Row>
            ) : null}
            {brief.constraints.length > 0 ? (
              <Row term={t("Constraints")}>
                <ul className="flex flex-col gap-1">
                  {brief.constraints.map((line) => (
                    <li key={line}>
                      <UserText>{line}</UserText>
                    </li>
                  ))}
                </ul>
              </Row>
            ) : null}
          </dl>
          {brief.assumptions.length > 0 ? (
            <div className="rounded-md border border-line bg-paper/[0.02] px-3.5 py-3">
              <p className="mb-2 text-xs text-steel font-medium">{t("What we assumed")}</p>
              <ul className="flex list-disc flex-col gap-1 ps-4 text-sm text-paper/80 marker:text-steel">
                {brief.assumptions.map((line) => (
                  <li key={line}>
                    <UserText>{line}</UserText>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </details>
    </section>
  );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-xs text-steel font-medium">{term}</dt>
      <dd className="text-paper/85">{children}</dd>
    </div>
  );
}
