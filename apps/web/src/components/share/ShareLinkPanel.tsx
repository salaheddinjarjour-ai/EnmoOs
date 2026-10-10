"use client";

import type { ShareKind, ShareLinkDto, ShareLinkListQuery } from "@enmo/shared";
import { useState, type FormEvent } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { CopyField } from "@/components/ui/CopyField";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { formatDate } from "@/components/ui/time";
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
  APPROVAL: "review link",
  REPORT: "report link",
  CONTRACT: "contract link",
};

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
  const links = useShareLinks({ kind, ...target }, { enabled: canManage });
  const create = useCreateShareLink();
  const revoke = useRevokeShareLink();
  const [label, setLabel] = useState("");
  const [days, setDays] = useState(String(EXPIRY_CHOICES[1]!.days));
  const [fresh, setFresh] = useState<{ id: string; url: string } | null>(null);

  if (!canManage) {
    return (
      <p className={cx("text-sm text-steel", className)}>
        A manager or admin makes the {WHAT[kind]} for {clientName}.
      </p>
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate(
      { kind, ...target, label, expiresInDays: Number(days) },
      {
        onSuccess: (created) => {
          setFresh({
            id: created.link.id,
            url: absoluteShareUrl(window.location.origin, created.path),
          });
          setLabel("");
        },
      },
    );
  }

  return (
    <section
      aria-label={`${clientName}: ${WHAT[kind]}s`}
      className={cx("flex flex-col gap-4", className)}
    >
      {fresh ? (
        <div className="flex flex-col gap-3 rounded-xl border border-enmo/40 bg-enmo/[0.04] p-4">
          <CopyField
            label={`The ${WHAT[kind]} for ${clientName}`}
            value={fresh.url}
            hint="Copy it now: it is shown this once. Anyone with the link can open it, so send it only to the client."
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
              Send on WhatsApp
            </ButtonLink>
            <Button variant="ghost" size="sm" onClick={() => setFresh(null)}>
              Done
            </Button>
          </div>
        </div>
      ) : null}

      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <Input
          label="Who is it for?"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          maxLength={120}
          placeholder="Ahmad, marketing lead"
          className="min-w-48 flex-1"
        />
        <Select
          label="Works for"
          options={EXPIRY_CHOICES.map((choice) => ({
            value: String(choice.days),
            label: choice.label,
          }))}
          value={days}
          onChange={(event) => setDays(event.target.value)}
          className="w-32"
        />
        <Button type="submit" variant="primary" loading={create.isPending}>
          Make a {WHAT[kind]}
        </Button>
      </form>
      {create.isError ? <FormAlert>{errorMessage(create.error)}</FormAlert> : null}
      {revoke.isError ? <FormAlert>{errorMessage(revoke.error)}</FormAlert> : null}

      {links.data && links.data.length > 0 ? (
        <ul aria-label="Links made" className="divide-y divide-line rounded-xl border border-line">
          {links.data.map((link) => (
            <LinkRow
              key={link.id}
              link={link}
              revoking={revoke.isPending && revoke.variables === link.id}
              onRevoke={() => revoke.mutate(link.id)}
            />
          ))}
        </ul>
      ) : links.data ? (
        <p className="text-sm text-steel">
          No link yet. Make one, then send it to {clientName}: they need no account.
        </p>
      ) : null}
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
          {link.label || "No name given"}
        </span>
        <span className="text-xs text-steel">
          {linkStatusLine(link)}
          {active ? ` · works until ${formatDate(link.expiresAt)}` : ""}
          {link.createdBy ? ` · made by ${link.createdBy.name}` : ""}
        </span>
      </span>
      {active ? (
        <Button variant="ghost" size="sm" loading={revoking} onClick={onRevoke}>
          Revoke
        </Button>
      ) : null}
    </li>
  );
}
