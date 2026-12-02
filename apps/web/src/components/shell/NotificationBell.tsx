"use client";

import { rich, t, tMessage, tPlural } from "@/i18n";
import type { AlertDto, ApprovalRequestDto } from "@enmo/shared";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ALERT_KIND_LABEL,
  ALERT_KIND_TONE,
  type AlertTone,
} from "@/components/dashboard/alerts-model";
import { cx } from "@/components/ui/cx";
import { Name } from "@/components/ui/Name";
import { RelativeTime } from "@/components/ui/time";
import { shotLabel } from "@/components/vault/vault-model";
import { useAssetList } from "@/hooks/useAssets";
import { useClientReviews } from "@/hooks/useClientReviews";
import { useContracts } from "@/hooks/useContracts";
import { WhatsAppPicker } from "@/components/whatsapp/WhatsAppPicker";
import { useDashboardAlerts } from "@/hooks/useDashboard";
import { usePasswordResets } from "@/hooks/usePasswordReset";
import { useCan, useSession } from "@/lib/auth";
import { withClient } from "@/lib/client-param";
import { commaList } from "@/lib/comma-list";
import { formatNavCount } from "@/lib/nav";
import { appOrigin, notificationMessage } from "@/lib/whatsapp";
import { BELL_BADGE_CLASS, BELL_STALE_DAYS, bellAlerts, bellBadge } from "./bell-model";
import { useDismissedAlerts } from "./useDismissedAlerts";

/*
 * The bell (UI revision R3): what needs a person, in one place. The API's open alerts (failed or
 * stuck work, escalations, held posts, budget, expiring tokens; refetched on every `alert` event),
 * the approval rounds waiting on the viewer and the changes clients asked for through their review
 * links (refetched on every `entity.updated` for a client answer), each row linking to where it
 * is handled. The badge counts only what asks for something (bell-model.ts): good news and alerts
 * older than two weeks are listed but not counted, and an alert can be dismissed from this browser.
 * Below them, the takes still rendering, for information only. Each row that asks for something can
 * be passed on to a teammate over WhatsApp (WhatsAppPicker).
 */

/** Rendering takes listed before "and N more in EnmoLab". */
const RENDERING_SHOWN = 4;

type RowTone = AlertTone | "steel";

export function NotificationBell({ approvals }: { approvals: readonly ApprovalRequestDto[] }) {
  const alerts = useDashboardAlerts();
  const rendering = useAssetList({ inFlight: true });
  const renders = rendering.data?.pages[0]?.items ?? [];
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = alerts.data;
  const { user } = useSession();
  const { dismissed, dismiss } = useDismissedAlerts(user.id, items);
  const { current, older } = useMemo(
    () => bellAlerts(items ?? [], dismissed, new Date()),
    [items, dismissed],
  );
  const clientAsks = useClientReviews({ unhandled: true }).data ?? [];
  // A declined agreement stays here until someone withdraws or voids it: a person has to answer it.
  const declined = useContracts({ status: "DECLINED" }).data ?? [];
  // A teammate who can't sign in can't chase anyone in here: their request comes first.
  const resets = usePasswordResets({ enabled: useCan("users.manage") });
  const lockedOut = (resets.data ?? []).flatMap((state) =>
    state.requestedAt ? [{ ...state, requestedAt: state.requestedAt }] : [],
  );
  const badge = bellBadge({
    alerts: current,
    approvals: approvals.length,
    approvalPostIds: approvals.map((request) => request.post.id),
    clientAsks: clientAsks.length,
    declined: declined.length,
    resetRequests: lockedOut.length,
  });
  const { count } = badge;
  const listed = count + current.length + older.length > 0;

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const alertRow = (alert: AlertDto, tone: RowTone) => {
    const label = ALERT_KIND_LABEL[alert.kind];
    const text = tMessage(alert.message);
    return (
      <Row
        key={alert.id}
        href={alert.href ?? "/command"}
        tone={tone}
        label={label}
        text={text}
        at={alert.createdAt}
        onNavigate={() => setOpen(false)}
        share={{ text }}
        dismissal={{ what: commaList([label, text]), onDismiss: () => dismiss(alert) }}
      />
    );
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={
          count > 0 ? t("Notifications, {count} need attention", { count }) : t("Notifications")
        }
        className="relative flex size-9 items-center justify-center rounded-full pointer-coarse:size-11 text-paper/75 transition-colors hover:bg-paper/[0.06] hover:text-paper"
      >
        <svg
          aria-hidden
          viewBox="0 0 16 16"
          className="size-[18px]"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 11.5V7.5a4 4 0 0 1 8 0v4l1 1.5H3zM6.5 14a1.5 1.5 0 0 0 3 0" />
        </svg>
        {count > 0 && badge.tone ? (
          <span
            data-tone={badge.tone}
            className={cx(
              "absolute -top-0.5 -end-0.5 min-w-4 pointer-coarse:top-0.5 pointer-coarse:end-0.5 rounded-full px-1 text-center text-[10px] leading-4 font-semibold tabular-nums",
              BELL_BADGE_CLASS[badge.tone],
            )}
          >
            {formatNavCount(count)}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label={t("What needs you")}
          className="animate-fade-in fixed inset-x-2 top-[calc(var(--shell-top)+0.25rem)] z-40 flex max-h-[min(32rem,70dvh)] flex-col sm:absolute sm:inset-x-auto sm:top-11 sm:end-0 sm:w-96 overflow-hidden rounded-2xl border border-line bg-panel shadow-[0_24px_60px_-20px_rgb(0_0_0/0.35)]"
        >
          <div className="flex items-baseline justify-between border-b border-line px-4 py-3">
            <span className="text-sm font-medium text-paper">{t("Notifications")}</span>
            <span className="text-xs text-steel">
              {count > 0
                ? tPlural(count, {
                    one: "{count} needs attention",
                    other: "{count} need attention",
                  })
                : listed
                  ? t("Nothing needs you")
                  : t("All clear")}
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
            {!listed ? (
              <p className="px-4 py-8 text-center text-sm text-steel">
                {t(
                  "Nothing needs you right now. Failed renders, questions from the agents, posts held back or waiting for your approval, changes a client asked for and agreements a client declined show up here.",
                )}
              </p>
            ) : null}
            {lockedOut.map((person) => (
              <Row
                key={person.userId}
                href="/admin/users"
                tone="amber"
                label={t("Forgot their password")}
                text={
                  <>
                    {rich("{person} asked for a reset link", {
                      person: <Name>{person.name}</Name>,
                    })}
                  </>
                }
                at={person.requestedAt}
                onNavigate={() => setOpen(false)}
              />
            ))}
            {/* What a client said comes first: a person on the other side is waiting for an answer. */}
            {clientAsks.map((review) => (
              <Row
                key={review.id}
                href={`/brief/${encodeURIComponent(review.campaign.id)}`}
                tone="amber"
                label={t("{who} asked for changes", {
                  who: review.reviewerName || t("The client"),
                })}
                text={
                  <>
                    <Name>{review.client.name}</Name> · {review.post.ref}
                    {review.comment ? (
                      <>
                        : <Name>{review.comment}</Name>
                      </>
                    ) : null}
                  </>
                }
                at={review.createdAt}
                onNavigate={() => setOpen(false)}
                share={{
                  text: `${review.client.name} · ${review.post.ref}${review.comment ? `: ${review.comment}` : ""}`,
                }}
              />
            ))}
            {declined.map((contract) => (
              <Row
                key={contract.id}
                href={`/clients/${encodeURIComponent(contract.client.id)}?tab=contracts`}
                tone="amber"
                label={t("{client} declined an agreement", { client: contract.client.name })}
                text={`${contract.number}${contract.declinedReason ? `: ${contract.declinedReason}` : ""}`}
                at={contract.declinedAt ?? contract.updatedAt}
                onNavigate={() => setOpen(false)}
                share={{
                  text: `${contract.number}${contract.declinedReason ? `: ${contract.declinedReason}` : ""}`,
                }}
              />
            ))}
            {current.map((alert) => alertRow(alert, ALERT_KIND_TONE[alert.kind]))}
            {approvals.map((request) => (
              <Row
                key={request.id}
                href={withClient("/approvals", request.client.id)}
                tone="green"
                label={t("Waiting for your approval")}
                text={
                  <>
                    <Name>{request.client.name}</Name> · <Name>{request.campaign.name}</Name> ·{" "}
                    {request.post.ref}
                  </>
                }
                at={request.createdAt}
                onNavigate={() => setOpen(false)}
                share={{
                  // It waits on the viewer; passed on, it is a post waiting for an approval.
                  label: t("A post waiting for approval"),
                  text: `${request.client.name} · ${request.campaign.name} · ${request.post.ref}`,
                }}
              />
            ))}
            {older.length > 0 ? (
              <div className="mt-1 border-t border-line pt-1">
                <p className="px-4 pt-2 pb-1 text-xs font-medium text-steel">
                  {t("Older than {count} weeks · not counted", { count: BELL_STALE_DAYS / 7 })}
                </p>
                {older.map((alert) => alertRow(alert, "steel"))}
              </div>
            ) : null}
            {renders.length > 0 ? (
              <div className="mt-1 border-t border-line pt-1">
                <p className="px-4 pt-2 pb-1 text-xs font-medium text-steel">
                  {t("Rendering now")}
                </p>
                {renders.slice(0, RENDERING_SHOWN).map((take) => (
                  <Row
                    key={take.id}
                    href={`/lab?asset=${encodeURIComponent(take.id)}`}
                    tone="steel"
                    label={take.status === "QUEUED" ? t("Queued") : t("Rendering")}
                    text={
                      <>
                        <Name>{take.client.name}</Name> · {shotLabel(take)} v{take.version}
                      </>
                    }
                    at={take.createdAt}
                    onNavigate={() => setOpen(false)}
                  />
                ))}
                {renders.length > RENDERING_SHOWN || rendering.hasNextPage ? (
                  <Link
                    href="/lab"
                    onClick={() => setOpen(false)}
                    className="block px-4 py-2 text-xs text-steel hover:text-paper"
                  >
                    {t("More rendering in EnmoLab")}
                  </Link>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Row({
  href,
  tone,
  label,
  text,
  at,
  onNavigate,
  share,
  dismissal,
}: {
  href: string;
  tone: RowTone;
  label: string;
  text: ReactNode;
  at: string;
  onNavigate: () => void;
  /**
   * The row's words as plain text (and its label, when another one reads better to whoever gets
   * it): given, the row can be sent to a teammate on WhatsApp.
   */
  share?: { text: string; label?: string };
  /**
   * Hides the row in this browser (alerts only; approvals and client asks resolve themselves).
   * `what` names the row for the button's label.
   */
  dismissal?: { what: string; onDismiss: () => void };
}) {
  return (
    <div className="flex items-start transition-colors hover:bg-paper/[0.04]">
      <Link href={href} onClick={onNavigate} className="flex min-w-0 flex-1 gap-3 px-4 py-2.5">
        <span
          aria-hidden
          className={cx(
            "mt-1.5 size-2 flex-none rounded-full",
            tone === "red" && "bg-red-500",
            tone === "amber" && "bg-amber-400",
            tone === "green" && "bg-enmo",
            tone === "steel" && "bg-steel/60",
          )}
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs font-medium text-steel">
            {label} · <RelativeTime iso={at} />
          </span>
          <span className="line-clamp-2 text-[13px] leading-snug text-paper">{text}</span>
        </span>
      </Link>
      {share ? (
        <WhatsAppPicker
          className="mt-1"
          what={commaList([label, share.text])}
          message={(to) =>
            notificationMessage(
              { label: share.label ?? label, text: share.text, href },
              to,
              appOrigin(),
            )
          }
        />
      ) : null}
      {dismissal ? (
        <button
          type="button"
          onClick={dismissal.onDismiss}
          aria-label={t("Dismiss: {what}", { what: dismissal.what })}
          title={t("Dismiss from this browser")}
          className="mt-1 me-2 flex size-9 flex-none items-center justify-center rounded-lg text-steel transition-colors hover:bg-paper/[0.06] hover:text-paper"
        >
          <svg
            aria-hidden
            viewBox="0 0 16 16"
            className="size-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
          >
            <path d="m4 4 8 8M12 4l-8 8" />
          </svg>
        </button>
      ) : null}
    </div>
  );
}
