"use client";

import { rich, t } from "@/i18n";
import type { ShareKind, ShareLinkDto, ShareLinkListQuery } from "@enmo/shared";
import { useState, type FormEvent } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CopyField } from "@/components/ui/CopyField";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { formatDate } from "@/components/ui/time";
import { useToast } from "@/components/ui/Toast";
import { useCreateShareLink, useRevokeShareLink, useShareLinks } from "@/hooks/useShareLinks";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import {
  absoluteShareUrl,
  EXPIRY_CHOICES,
  linkStatusLine,
  shareMessage,
  whatsappShareUrl,
} from "./share-model";

/*
 * The link panel every client-facing feature uses (Phase 2, Step A): the links already made for
 * one target, and a form to make another. A new link's address is shown once, with Copy and a
 * WhatsApp hand-off; after that only its label, state and open count remain, because the token
 * isn't stored. Making and revoking need shareLinks.manage; others see why there is no button.
 */

const WHAT: Readonly<Record<ShareKind, string>> = {
  APPROVAL: t("review link"),
  REPORT: t("report link"),
  CONTRACT: t("contract link"),
};

/** What a revoked link stops opening. */
const OPENS: Readonly<Record<ShareKind, string>> = {
  APPROVAL: t("the review page"),
  REPORT: t("the report"),
  CONTRACT: t("the contract"),
};

const LABEL_REQUIRED = t("Say who the link is for, so the team can tell the links apart later.");

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function ShareLinkPanel({
  kind,
  target,
  clientName,
  className,
}: {
  kind: ShareKind;
  /** Exactly the id the kind needs: a campaign (review), a report or a contract. */
  target: Pick<ShareLinkListQuery, "campaignId" | "reportId" | "contractId">;
  clientName: string;
  className?: string;
}) {
  const canManage = useCan("shareLinks.manage");
  const toast = useToast();
  const links = useShareLinks({ kind, ...target }, { enabled: canManage });
  const create = useCreateShareLink();
  const revoke = useRevokeShareLink();
  const [label, setLabel] = useState("");
  const [labelError, setLabelError] = useState<string | null>(null);
  const [days, setDays] = useState(String(EXPIRY_CHOICES[1]!.days));
  const [fresh, setFresh] = useState<{ id: string; url: string } | null>(null);
  const [revoking, setRevoking] = useState<ShareLinkDto | null>(null);

  if (!canManage) {
    return (
      <p className={cx("text-sm text-steel", className)}>
        {rich("A manager or admin makes the {kind} for {clientName}.", {
          kind: WHAT[kind],
          clientName,
        })}
      </p>
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = label.trim();
    if (!name) {
      setLabelError(LABEL_REQUIRED);
      return;
    }
    create.mutate(
      { kind, ...target, label: name, expiresInDays: Number(days) },
      {
        onSuccess: (created) => {
          setFresh({
            id: created.link.id,
            url: absoluteShareUrl(window.location.origin, created.path),
          });
          setLabel("");
          toast.success(
            t("{capitalize} made for {name}", { capitalize: capitalize(WHAT[kind]), name }),
            t("Copy it now: the address is shown this once."),
          );
        },
      },
    );
  }

  function confirmRevoke() {
    if (!revoking) return;
    const link = revoking;
    revoke.mutate(link.id, {
      onSuccess: () => {
        setRevoking(null);
        toast.success(
          t("{capitalize} for {link} revoked", {
            capitalize: capitalize(WHAT[kind]),
            link: link.label || t("the client"),
          }),
          t("It no longer opens {kind}. Make a new one if {clientName} still needs a link.", {
            kind: OPENS[kind],
            clientName,
          }),
        );
      },
    });
  }

  return (
    <section
      aria-label={`${clientName}: ${WHAT[kind]}s`}
      className={cx("flex flex-col gap-4", className)}
    >
      {fresh ? (
        <div className="flex flex-col gap-3 rounded-xl border border-enmo/40 bg-enmo/[0.04] p-4">
          <CopyField
            label={t("The {kind} for {clientName}", { kind: WHAT[kind], clientName })}
            value={fresh.url}
            hint={t(
              "Copy it now: it is shown this once. Anyone with the link can open it, so send it only to the client.",
            )}
            buttonVariant="primary"
          />
          <div className="flex flex-wrap items-center gap-2">
            <ButtonLink
              href={whatsappShareUrl(shareMessage(kind, clientName, fresh.url))}
              target="_blank"
              rel="noopener noreferrer"
              variant="secondary"
              size="sm"
            >
              {t("Send on WhatsApp")}
            </ButtonLink>
            <Button variant="ghost" size="sm" onClick={() => setFresh(null)}>
              {t("Done")}
            </Button>
          </div>
        </div>
      ) : null}

      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <Input
          label={t("Who is it for?")}
          value={label}
          onChange={(event) => {
            setLabel(event.target.value);
            if (labelError && event.target.value.trim()) setLabelError(null);
          }}
          maxLength={120}
          placeholder={t("Ahmad, marketing lead")}
          error={labelError}
          className="min-w-48 flex-1"
        />
        <Select
          label={t("Works for")}
          options={EXPIRY_CHOICES.map((choice) => ({
            value: String(choice.days),
            label: choice.label,
          }))}
          value={days}
          onChange={(event) => setDays(event.target.value)}
          className="w-32"
        />
        <Button type="submit" variant="primary" loading={create.isPending}>
          {rich("Make a {kind}", { kind: WHAT[kind] })}
        </Button>
      </form>
      {create.isError ? <FormAlert>{errorMessage(create.error)}</FormAlert> : null}

      {links.data && links.data.length > 0 ? (
        <ul
          aria-label={t("Links made")}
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
          {rich("No link yet. Make one, then send it to {clientName}: they need no account.", {
            clientName,
          })}
        </p>
      ) : null}

      <ConfirmDialog
        open={revoking !== null}
        onClose={() => {
          if (!revoke.isPending) setRevoking(null);
        }}
        title={t("Revoke the {kind} for {revoking}?", {
          kind: WHAT[kind],
          revoking: revoking?.label || clientName,
        })}
        description={t(
          "Anyone who has it is shut out at once: it stops opening {kind}. This can't be undone; make a new link if {clientName} still needs one.",
          { kind: OPENS[kind], clientName },
        )}
        confirmLabel={t("Revoke link")}
        pending={revoke.isPending}
        error={revoke.isError ? errorMessage(revoke.error) : null}
        onConfirm={confirmRevoke}
      />
    </section>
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
        <span className={cx("truncate text-sm", active ? "text-paper" : "text-steel")}>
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
      {active ? (
        <Button variant="ghost" size="sm" loading={revoking} onClick={onRevoke}>
          {t("Revoke")}
        </Button>
      ) : null}
    </li>
  );
}
