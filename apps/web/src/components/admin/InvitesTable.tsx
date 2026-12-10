"use client";

import { t, tPlural } from "@/i18n";
import type { InviteDto, InviteStatus } from "@enmo/shared";
import { ROLE_LABEL } from "@/i18n/shared";
import { useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { FormAlert } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { UserText } from "@/components/ui/UserText";
import { formatDate } from "@/components/ui/time";
import { useToast } from "@/components/ui/Toast";
import { useInvites, useRevokeInvite } from "@/hooks/useTeam";
import { errorMessage } from "@/lib/api";
import { ROW_CLASS, TABLE_CLASS, TBODY_CLASS, TableSection, Td, Th, THEAD_CLASS } from "./Table";

const STATUS: Readonly<Record<InviteStatus, { tone: BadgeTone; label: string }>> = {
  PENDING: { tone: "neutral", label: t("Pending") },
  ACCEPTED: { tone: "positive", label: t("Accepted##invite") },
  REVOKED: { tone: "muted", label: t("Revoked##invite") },
  EXPIRED: { tone: "warning", label: t("Expired##invite") },
};

export function InvitesTable() {
  const toast = useToast();
  const invites = useInvites();
  const revoke = useRevokeInvite();
  const [revoking, setRevoking] = useState<InviteDto | null>(null);

  return (
    <TableSection
      title={t("Invites")}
      description={t(
        "Links work once and expire after seven days. The link itself is only shown when it's created.",
      )}
    >
      {invites.isError ? (
        <div className="flex flex-col items-start gap-3 p-5">
          <FormAlert>{errorMessage(invites.error)}</FormAlert>
          <Button size="sm" onClick={() => void invites.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : invites.data?.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-steel">{t("No invites yet.")}</p>
      ) : (
        <table className={TABLE_CLASS}>
          <caption className="sr-only">{t("Invites")}</caption>
          <thead className={THEAD_CLASS}>
            <tr>
              <Th>{t("Email")}</Th>
              <Th>{t("Role")}</Th>
              <Th>{t("Status")}</Th>
              <Th>{t("Invited by")}</Th>
              <Th>{t("Expires")}</Th>
              <Th className="text-end">
                <span className="sr-only">{t("Actions")}</span>
              </Th>
            </tr>
          </thead>
          <tbody className={TBODY_CLASS}>
            {invites.data
              ? invites.data.map((invite) => (
                  <tr key={invite.id} className={ROW_CLASS}>
                    <Td className="tabular-nums text-[12px] text-paper">{invite.email}</Td>
                    <Td label={t("Role")} className="text-paper/90">
                      <span className="flex flex-col">
                        <span>{ROLE_LABEL[invite.role]}</span>
                        {invite.clientAccess === "CHOSEN" ? (
                          <span className="text-xs text-steel">
                            {invite.clientCount === 0
                              ? t("Their own projects only")
                              : tPlural(invite.clientCount, {
                                  one: "Their own · {count} project",
                                  other: "Their own · {count} projects",
                                })}
                          </span>
                        ) : null}
                      </span>
                    </Td>
                    <Td label={t("Status")}>
                      <Badge tone={STATUS[invite.status].tone}>{STATUS[invite.status].label}</Badge>
                    </Td>
                    <Td label={t("Invited by")} className="text-steel">
                      <UserText>{invite.invitedBy.name}</UserText>
                    </Td>
                    <Td
                      label={invite.acceptedAt ? t("Joined") : t("Expires")}
                      className="tabular-nums text-xs text-steel"
                    >
                      {invite.acceptedAt
                        ? t("joined {date}", { date: formatDate(invite.acceptedAt) })
                        : formatDate(invite.expiresAt)}
                    </Td>
                    <Td className="text-end max-sm:justify-end">
                      {invite.status === "PENDING" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t("Revoke invite for {email}", { email: invite.email })}
                          onClick={() => setRevoking(invite)}
                        >
                          {t("Revoke")}
                        </Button>
                      ) : null}
                    </Td>
                  </tr>
                ))
              : Array.from({ length: 2 }, (_, index) => (
                  <tr key={index} className={ROW_CLASS}>
                    <Td colSpan={6}>
                      <Skeleton className="h-8 w-full" />
                    </Td>
                  </tr>
                ))}
          </tbody>
        </table>
      )}

      <ConfirmDialog
        open={revoking !== null}
        onClose={() => {
          setRevoking(null);
          revoke.reset();
        }}
        title={t("Revoke this invite?")}
        description={
          revoking
            ? t("The link for {email} stops working immediately.", { email: revoking.email })
            : undefined
        }
        confirmLabel={t("Revoke invite")}
        pending={revoke.isPending}
        error={revoke.isError ? errorMessage(revoke.error) : null}
        onConfirm={() => {
          if (!revoking) return;
          revoke.mutate(revoking.id, {
            onSuccess: () => {
              toast.success(t("Invite for {email} revoked", { email: revoking.email }));
              setRevoking(null);
            },
          });
        }}
      />
    </TableSection>
  );
}
