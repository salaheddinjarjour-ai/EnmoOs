"use client";

import { rich, t } from "@/i18n";
import type { ClientDto, ShareLinkDto } from "@enmo/shared";
import Link from "next/link";
import { useState } from "react";
import { ClientAnswers } from "@/components/review/ClientAnswers";
import { canReviewByLink } from "@/components/review/review-model";
import { linkStatusLine } from "@/components/share/share-model";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { formatDate } from "@/components/ui/time";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useRevokeShareLink, useShareLinks } from "@/hooks/useShareLinks";
import { useUpdateClient } from "@/hooks/useClients";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { EditorSection } from "../EditorFrame";
import {
  SCHEDULE_APPROVAL_DESCRIPTION,
  SCHEDULE_APPROVAL_LABEL,
  scheduleSavedNotice,
  switchSavedNotice,
} from "./access-model";

/*
 * What the client sees and signs off (Phase 2, unit A): whether their approval is required before
 * a post is scheduled, whether a manager approves each publishing time first (milestone 7), the
 * review links made for them, and what they answered. Review links are made from a campaign's
 * thread, where the posts are; this lists them all in one place.
 */

export function ClientAccessTab({
  client,
  readOnlyReason,
}: {
  client: ClientDto;
  /** Why the viewer can't change this client (their role, or the client is archived); null if they can. */
  readOnlyReason: string | null;
}) {
  const update = useUpdateClient(client.id);
  const timing = useUpdateClient(client.id);
  const toast = useToast();
  const canManageLinks = useCan("shareLinks.manage");
  const links = useShareLinks(
    { clientId: client.id, kind: "APPROVAL" },
    { enabled: canManageLinks },
  );
  const revoke = useRevokeShareLink();
  const [revoking, setRevoking] = useState<ShareLinkDto | null>(null);
  const campaigns = useCampaigns({ clientId: client.id });
  const reviewable = (campaigns.data ?? []).filter((campaign) => canReviewByLink(campaign.status));

  // Revoking shuts the client out at once and can't be undone: a confirmation first, a toast after.
  function confirmRevoke() {
    if (!revoking) return;
    const link = revoking;
    revoke.mutate(link.id, {
      onSuccess: () => {
        setRevoking(null);
        toast.success(
          t("Review link for {name} revoked", { name: link.label || client.name }),
          t(
            "It no longer opens the review page. Make a new one in the campaign's thread if {client} still needs a link.",
            { client: client.name },
          ),
        );
      },
    });
  }

  return (
    <div className="flex flex-col gap-12">
      <EditorSection
        title={t("Approval before publishing")}
        description={t(
          "Decide what a post waits for before it goes into the calendar: the client's own approval, and a manager's approval of its publishing time.",
        )}
      >
        <div className="flex flex-col gap-3">
          <Checkbox
            label={t("Wait for the client's approval before scheduling")}
            description={t(
              "A post the team approved is scheduled only once the client has approved the same version through their review link. If the post changes after that, the client is asked again. Turning this off lets held posts go ahead.",
            )}
            checked={client.requireClientApproval}
            disabled={readOnlyReason !== null || update.isPending}
            onChange={(event) =>
              update.mutate(
                { requireClientApproval: event.target.checked },
                {
                  onSuccess: (saved) => {
                    const notice = switchSavedNotice(saved, client.name);
                    toast.success(notice.title, notice.detail);
                  },
                },
              )
            }
          />
          {update.isError ? <FormAlert>{errorMessage(update.error)}</FormAlert> : null}
          <Checkbox
            label={SCHEDULE_APPROVAL_LABEL}
            description={SCHEDULE_APPROVAL_DESCRIPTION}
            checked={client.scheduleApproval}
            disabled={readOnlyReason !== null || timing.isPending}
            onChange={(event) =>
              timing.mutate(
                { scheduleApproval: event.target.checked },
                {
                  onSuccess: (saved) => {
                    const notice = scheduleSavedNotice(saved, client.name);
                    toast.success(notice.title, notice.detail);
                  },
                },
              )
            }
          />
          {timing.isError ? <FormAlert>{errorMessage(timing.error)}</FormAlert> : null}
          {readOnlyReason ? <p className="text-sm text-steel">{readOnlyReason}</p> : null}
        </div>
      </EditorSection>

      <EditorSection
        title={t("Review links")}
        description={t(
          "Private links that let the client read a campaign's posts and answer them, with no account. Each link belongs to one campaign.",
        )}
      >
        {canManageLinks ? (
          <div className="flex flex-col gap-3">
            {links.data && links.data.length > 0 ? (
              <ul
                aria-label={t("Review links")}
                className="divide-y divide-line rounded-xl border border-line"
              >
                {links.data.map((link) => (
                  <LinkRow
                    key={link.id}
                    link={link}
                    revoking={revoke.isPending && revoke.variables === link.id}
                    onRevoke={() => setRevoking(link)}
                  />
                ))}
              </ul>
            ) : links.data ? (
              <p className="text-sm text-steel">
                {rich("No review link has been made for {client}.", {
                  client: <UserText>{client.name}</UserText>,
                })}
              </p>
            ) : links.isError ? (
              <FormAlert>{errorMessage(links.error)}</FormAlert>
            ) : null}
            <ConfirmDialog
              open={revoking !== null}
              onClose={() => {
                if (!revoke.isPending) setRevoking(null);
              }}
              title={t("Revoke the review link for {name}?", {
                name: revoking?.label || client.name,
              })}
              description={t(
                "Anyone who has it is shut out at once: it stops opening the review page. This can't be undone; make a new link in the campaign's thread if {client} still needs one.",
                { client: client.name },
              )}
              confirmLabel={t("Revoke link")}
              pending={revoke.isPending}
              error={revoke.isError ? errorMessage(revoke.error) : null}
              onConfirm={confirmRevoke}
            />
            {campaigns.data ? (
              reviewable.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm text-steel">
                    {t("Make a link in the campaign's thread, under Client review:")}
                  </p>
                  <ul className="flex flex-wrap gap-2">
                    {reviewable.map((campaign) => (
                      <li key={campaign.id}>
                        <ButtonLink
                          href={`/brief/${encodeURIComponent(campaign.id)}#client-review`}
                          variant="secondary"
                          size="sm"
                        >
                          <UserText>{campaign.name}</UserText>
                        </ButtonLink>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-sm text-steel">
                  {rich(
                    "No campaign of {client} has posts to show yet. Once one is in production, its link is made in the campaign's thread.",
                    { client: <UserText>{client.name}</UserText> },
                  )}
                </p>
              )
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-steel">
            {t("A manager or admin makes and ends review links.")}
          </p>
        )}
      </EditorSection>

      <EditorSection
        title={t("What they answered")}
        description={t("The client's newest answer about each post.")}
      >
        <ClientAnswers
          query={{ clientId: client.id }}
          showCampaign
          emptyText={t("{client} hasn't answered through a review link yet.", {
            client: client.name,
          })}
        />
      </EditorSection>
    </div>
  );
}

function LinkRow({
  link,
  revoking,
  onRevoke,
}: {
  link: ShareLinkDto;
  revoking: boolean;
  onRevoke: () => void;
}) {
  const active = link.state === "ACTIVE";
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span
          dir="auto"
          className={cx("truncate text-sm text-app-start", active ? "text-paper" : "text-steel")}
        >
          {link.label || t("No name given")}
        </span>
        <span className="text-xs text-steel">
          {active ? (
            link.createdBy ? (
              rich("{linkStatusLine} · works until {date} · made by {createdBy}", {
                linkStatusLine: linkStatusLine(link),
                date: formatDate(link.expiresAt),
                createdBy: link.createdBy.name,
              })
            ) : (
              rich("{linkStatusLine} · works until {date}", {
                linkStatusLine: linkStatusLine(link),
                date: formatDate(link.expiresAt),
              })
            )
          ) : link.createdBy ? (
            rich("{linkStatusLine} · made by {createdBy}", {
              linkStatusLine: linkStatusLine(link),
              createdBy: link.createdBy.name,
            })
          ) : (
            <>{linkStatusLine(link)}</>
          )}
        </span>
      </span>
      <span className="flex items-center gap-1">
        {link.campaignId ? (
          <Link
            href={`/brief/${encodeURIComponent(link.campaignId)}`}
            className="px-2 text-xs text-steel hover:text-paper"
          >
            {t("Open the thread")}
          </Link>
        ) : null}
        {active ? (
          <Button variant="ghost" size="sm" loading={revoking} onClick={onRevoke}>
            {t("Revoke")}
          </Button>
        ) : null}
      </span>
    </li>
  );
}
