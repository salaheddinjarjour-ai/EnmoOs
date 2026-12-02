import { intlLocale, t, tPlural } from "@/i18n";
import type { LearningDto, LearningEvidenceDto } from "@enmo/shared";
import { formatLift, liftCheck } from "@/components/dashboard/learning-model";
import { CLIENT_PARAM, withClient } from "@/lib/client-param";

/*
 * "What we learned" (full experience plan, milestone 7): each learning the Analyst wrote for one
 * client, read as the measured fact first (the lift the scores show, beside the one the Analyst
 * claimed), then the suggestion, then the posts it rests on, each a link to its campaign, with the
 * live post only where it was really published and "test numbers" where it never was. "Use in a
 * new Brief" opens the Brief with the suggestion in its composer, to send or change. Pure, so it
 * is unit-tested.
 */

export const INSIGHTS_PATH = "/results/insights";

/** `/results/insights?client=…`. */
export function insightsHref(clientId: string | null): string {
  return withClient(INSIGHTS_PATH, clientId);
}

/** The Brief's composer starts with this text, once; it is never sent by itself. */
export const BRIEF_TEXT_PARAM = "text";

/** `/brief?client=…&text=…`: a new brief for the client, its composer holding `text`. */
export function newBriefHref(clientId: string, text: string): string {
  const params = new URLSearchParams();
  params.set(CLIENT_PARAM, clientId);
  params.set(BRIEF_TEXT_PARAM, text);
  return `/brief?${params.toString()}`;
}

export interface MeasuredFact {
  /** "1.42×": what the evidence's scores show. */
  measured: string;
  /** "1.60×": what the Analyst said. */
  claimed: string;
  /** Said when the two part ways; null when they agree. */
  gap: string | null;
}

/** The lift as measured, beside the one the Analyst claimed, and whether they agree. */
export function measuredFact(
  learning: Pick<LearningDto, "claimedLift" | "computedLift">,
): MeasuredFact {
  const check = liftCheck(learning);
  return {
    measured: formatLift(learning.computedLift),
    claimed: formatLift(learning.claimedLift),
    gap:
      check === "matches"
        ? null
        : check === "overstated"
          ? t("The scores show less than the Analyst claimed.")
          : t("The scores show more than the Analyst claimed."),
  };
}

export interface EvidenceLink {
  key: string;
  /** "p3 · What makes the iced line worth the wait?" */
  label: string;
  campaign: string;
  /** The post's campaign, where the post is. */
  href: string;
  /** The live post, only when it was really published. */
  liveUrl: string | null;
  /** "Test numbers", "Live 3 Nov", "Never went live". */
  note: string;
  test: boolean;
}

/** "3 Nov": the day, in the client's own zone (the day it went live there). */
function dayIn(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(intlLocale("en-GB"), {
      day: "numeric",
      month: "short",
      timeZone,
    }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat(intlLocale("en-GB"), { day: "numeric", month: "short" }).format(
      new Date(iso),
    );
  }
}

/** One post a learning rests on, as a link the team can follow; its day in `timeZone`. */
export function evidenceLink(evidence: LearningEvidenceDto, timeZone: string): EvidenceLink {
  return {
    key: evidence.postId,
    label: `${evidence.ref} · ${evidence.title}`,
    campaign: evidence.campaign.name,
    href: `/brief/${encodeURIComponent(evidence.campaign.id)}`,
    liveUrl: evidence.testOnly ? null : evidence.liveUrl,
    note: evidence.testOnly
      ? t("Test numbers")
      : evidence.liveAt
        ? t("Live {dayIn}", { dayIn: dayIn(evidence.liveAt, timeZone) })
        : t("Never went live"),
    test: evidence.testOnly,
  };
}

/**
 * Said under a learning whose posts' numbers are test numbers: all of them (a rehearsal, not a
 * finding), or some of them. Null when every post was really published.
 */
export function testEvidenceNote(evidence: readonly LearningEvidenceDto[]): string | null {
  const test = evidence.filter((post) => post.testOnly).length;
  if (test === 0) return null;
  if (test === evidence.length) {
    return t(
      "Every post behind this learning has test numbers: they were never really published, so this is a rehearsal of the Analyst, not a finding.",
    );
  }
  return test === 1
    ? t(
        "1 of the {count} posts behind this learning has test numbers: it was never really published.",
        { count: evidence.length },
      )
    : t(
        "{test} of the {count} posts behind this learning have test numbers: they were never really published.",
        { test, count: evidence.length },
      );
}

/** "3 posts", "1 post". */
export function evidenceCount(evidence: readonly unknown[]): string {
  return tPlural(evidence.length, { one: "{count} post", other: "{count} posts" });
}
