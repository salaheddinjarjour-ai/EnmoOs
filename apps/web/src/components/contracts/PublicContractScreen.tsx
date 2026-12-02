"use client";

import { rich, t } from "@/i18n";
import {
  SIGNER_NAME_MAX,
  VERBATIM_TEXT_MAX_LENGTH,
  type PublicContract,
  type PublicContractResponse,
} from "@enmo/shared";
import { TYPED_NAME_NOTICE } from "@/i18n/shared";
import { useState, type FormEvent } from "react";
import { PublicLinkInvalid, PublicLinkLoading, PublicShell } from "@/components/public/PublicShell";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { formatDateTime } from "@/components/ui/time";
import { usePublicContract, usePublicContractAnswer } from "@/hooks/useContracts";
import { ApiError, errorMessage } from "@/lib/api";
import { fingerprint, signerNameError } from "./contract-model";
import { ContractText } from "./ContractText";

/*
 * /contract/[token]: the agreement a client opens from the link the team sent (Phase 2, unit F).
 * No account: the link is the key. It shows this one agreement, then lets the client accept it by
 * typing their full name, or decline with a reason. Accepting sends the hash of the text on the
 * page, so a text that changed since is refused rather than accepted unread. "Print" gives a clean
 * copy: the print rules turn the dark page into dark text on white and hide the controls.
 */

const PRINT_CSS = `@media print {
  :root {
    --color-void: #ffffff;
    --color-panel: #ffffff;
    --color-paper: #111111;
    --color-steel: #555555;
    --color-line: #d4d4d4;
  }
  html, body { background: #ffffff !important; }
  h2, h3, h4 { break-after: avoid; }
  li, section { break-inside: avoid; }
}`;

export function PublicContractScreen({ token }: { token: string }) {
  const page = usePublicContract(token);

  if (page.isError && page.error instanceof ApiError && page.error.status === 404) {
    return <PublicLinkInvalid />;
  }
  if (!page.data) {
    return page.isError ? (
      <PublicShell header={null} title={t("Agreement")}>
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-sm text-paper/80">{errorMessage(page.error)}</p>
          <Button variant="secondary" onClick={() => void page.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      </PublicShell>
    ) : (
      <PublicLinkLoading />
    );
  }
  return <ContractPage token={token} data={page.data} />;
}

function ContractPage({ token, data }: { token: string; data: PublicContractResponse }) {
  const { header, contract } = data;
  return (
    <PublicShell header={header} title={contract.title}>
      <style>{PRINT_CSS}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-steel">
          {rich("Agreement {number}", { number: contract.number })}
        </p>
        <Button variant="secondary" className="print:hidden" onClick={() => window.print()}>
          {t("Print")}
        </Button>
      </div>

      <article
        aria-label={t("Agreement {number}", { number: contract.number })}
        className="rounded-xl border border-line bg-panel/40 p-6 sm:p-8"
      >
        <ContractText body={contract.body} />
      </article>

      <div className="mt-8">
        {contract.status === "SENT" ? (
          <AnswerPanel token={token} contract={contract} clientName={header.clientName} />
        ) : contract.status === "ACCEPTED" ? (
          <AcceptedPanel contract={contract} />
        ) : (
          <DeclinedPanel contract={contract} />
        )}
      </div>
    </PublicShell>
  );
}

/** Accept with a typed name, or decline with a reason. */
function AnswerPanel({
  token,
  contract,
  clientName,
}: {
  token: string;
  contract: PublicContract;
  clientName: string;
}) {
  const answer = usePublicContractAnswer(token);
  const [name, setName] = useState("");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const nameError = signerNameError(name);

  function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (nameError) return;
    answer.mutate({ action: "accept", body: { name, version: contract.version, agree: true } });
  }

  function decline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason.trim()) return;
    answer.mutate({ action: "decline", body: { reason, version: contract.version } });
  }

  return (
    <section
      aria-label={t("Your answer")}
      className="flex flex-col gap-4 rounded-xl border border-line bg-panel/40 p-6 print:hidden"
    >
      {declining ? (
        <form onSubmit={decline} className="flex flex-col gap-4">
          <h2 className="font-display text-xl font-medium tracking-tight text-paper">
            {t("Decline this agreement")}
          </h2>
          <Textarea
            label={t("Why are you declining?")}
            hint={t("ENMO reads this and may send you a changed version.")}
            value={reason}
            rows={4}
            maxLength={VERBATIM_TEXT_MAX_LENGTH}
            showCount
            onChange={(event) => setReason(event.target.value)}
          />
          {answer.isError ? <FormAlert>{errorMessage(answer.error)}</FormAlert> : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant="danger"
              loading={answer.isPending}
              disabled={!reason.trim()}
            >
              {t("Send decline")}
            </Button>
            <Button variant="ghost" disabled={answer.isPending} onClick={() => setDeclining(false)}>
              {t("Back to the agreement")}
            </Button>
          </div>
        </form>
      ) : (
        <form onSubmit={accept} className="flex flex-col gap-4">
          <h2 className="font-display text-xl font-medium tracking-tight text-paper">
            {t("Accept this agreement")}
          </h2>
          <p className="text-sm leading-relaxed text-paper/80">
            {rich(
              "After reading the agreement above, type your full name to accept it on behalf of {clientName}.",
              { clientName },
            )}
          </p>
          <Input
            label={t("Your full name")}
            value={name}
            maxLength={SIGNER_NAME_MAX}
            autoComplete="name"
            onChange={(event) => setName(event.target.value)}
          />
          <p className="text-xs leading-relaxed text-steel">{TYPED_NAME_NOTICE}</p>
          {answer.isError ? <FormAlert>{errorMessage(answer.error)}</FormAlert> : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant="primary"
              loading={answer.isPending}
              disabled={nameError !== null}
            >
              {t("I agree")}
            </Button>
            <Button variant="ghost" disabled={answer.isPending} onClick={() => setDeclining(true)}>
              {t("Decline instead")}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function AcceptedPanel({ contract }: { contract: PublicContract }) {
  return (
    <section
      aria-label={t("Accepted##agreement")}
      className="flex flex-col gap-3 rounded-xl border border-enmo/40 bg-panel/40 p-6"
    >
      <h2 className="font-display text-xl font-medium tracking-tight text-paper">
        {contract.acceptedAt
          ? rich("Accepted by {acceptedName} on {dateTime}", {
              acceptedName: contract.acceptedName,
              dateTime: formatDateTime(contract.acceptedAt),
            })
          : rich("Accepted by {acceptedName}", { acceptedName: contract.acceptedName })}
      </h2>
      <p className="text-sm leading-relaxed text-paper/80">
        {t(
          "ENMO has kept this agreement exactly as shown above. It can't be changed. Print this page to keep a copy.",
        )}
      </p>
      <p className="text-xs leading-relaxed text-steel">
        {rich("Fingerprint of the text (SHA-256): {fingerprint}", {
          fingerprint: (
            <bdi dir="ltr" className="font-mono break-all">
              {fingerprint(contract.version)}
            </bdi>
          ),
        })}
      </p>
      <p className="text-xs leading-relaxed text-steel">{TYPED_NAME_NOTICE}</p>
    </section>
  );
}

function DeclinedPanel({ contract }: { contract: PublicContract }) {
  return (
    <section
      aria-label={t("Declined")}
      className="flex flex-col gap-3 rounded-xl border border-line bg-panel/40 p-6"
    >
      <h2 className="font-display text-xl font-medium tracking-tight text-paper">
        {contract.declinedAt
          ? rich("You declined this agreement on {dateTime}", {
              dateTime: formatDateTime(contract.declinedAt),
            })
          : t("You declined this agreement")}
      </h2>
      {contract.declinedReason ? (
        <p dir="auto" className="text-sm leading-relaxed whitespace-pre-line text-paper/80">
          {contract.declinedReason}
        </p>
      ) : null}
      <p className="text-sm leading-relaxed text-steel">
        {t("If you have changed your mind, ask your contact at ENMO to send it again.")}
      </p>
    </section>
  );
}
