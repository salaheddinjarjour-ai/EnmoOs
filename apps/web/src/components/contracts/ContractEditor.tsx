"use client";

import { rich, t } from "@/i18n";
import { CONTRACT_BODY_MAX, CONTRACT_TITLE_MAX, type ContractDto } from "@enmo/shared";
import { TYPED_NAME_NOTICE } from "@/i18n/shared";
import { useState } from "react";
import { ShareLinkPanel } from "@/components/share/ShareLinkPanel";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { formatDateTime } from "@/components/ui/time";
import {
  useContractTransition,
  useUpdateContract,
  type ContractTransition,
} from "@/hooks/useContracts";
import { errorMessage } from "@/lib/api";
import { commaList } from "@/lib/comma-list";
import {
  CONTRACT_STATE,
  buildUpdateRequest,
  contractActions,
  draftFields,
  feeLine,
  fingerprint,
  termLine,
  unfilledParts,
  type DraftFields,
} from "./contract-model";
import { ContractText } from "./ContractText";

/*
 * One contract, open (Phase 2, unit F). A draft is a form: title, fee, term and the text, which
 * can be previewed as the client will read it. Sent, declined and accepted contracts are shown
 * read-only, because the API refuses every change to them: a sent one can be withdrawn to a draft
 * (which ends its links) and sent again as a new version, and an accepted one is a record with
 * nothing left to do but share it. The link for the client is made here with ShareLinkPanel.
 */

const CONFIRM: Readonly<
  Record<
    ContractTransition,
    { title: string; confirm: string; tone: "danger" | "primary"; text: string }
  >
> = {
  send: {
    title: t("Send this agreement?"),
    confirm: t("Send"),
    tone: "primary",
    text: t(
      "Sending freezes the text. To change it afterwards you withdraw it, edit it and send it again as a new version. After sending, make a link for the client.",
    ),
  },
  withdraw: {
    title: t("Withdraw this agreement?"),
    confirm: t("Withdraw"),
    tone: "danger",
    text: t(
      "It goes back to a draft and every link to it stops working. If you send it again it is a new version and needs a new link.",
    ),
  },
  void: {
    title: t("Void this agreement?"),
    confirm: t("Void"),
    tone: "danger",
    text: t(
      "Voiding ends the agreement for good and its links stop working. The record stays in the list.",
    ),
  },
  refill: {
    title: t("Write the text again?"),
    confirm: t("Write again"),
    tone: "danger",
    text: t(
      "The text is written again from the template with the fee, the term and the campaign's plan as they are now. Anything you typed into the text is lost.",
    ),
  },
};

const DONE: Readonly<Record<ContractTransition, string>> = {
  send: t("Agreement sent. Make a link for the client below."),
  withdraw: t("Back to a draft"),
  void: t("Agreement voided"),
  refill: t("Text written again"),
};

export function ContractEditor({
  contract,
  clientName,
  canManage,
}: {
  contract: ContractDto;
  clientName: string;
  canManage: boolean;
}) {
  const toast = useToast();
  const update = useUpdateContract();
  const transition = useContractTransition();
  const [fields, setFields] = useState<DraftFields>(() => draftFields(contract));
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState<ContractTransition | null>(null);

  const state = CONTRACT_STATE[contract.status];
  const actions = contractActions(contract.status);
  const editable = canManage && actions.edit;
  const built = buildUpdateRequest(contract, fields);
  const errors = built.ok ? {} : built.errors;
  const dirty = !built.ok || built.request !== null;
  const unfilled = unfilledParts(contract.body);
  const set = (change: Partial<DraftFields>) => setFields((current) => ({ ...current, ...change }));

  function save() {
    if (!built.ok || !built.request) return;
    update.mutate(
      { id: contract.id, ...built.request },
      {
        onSuccess: () => toast.success(t("Saved")),
        onError: (error) => toast.error(t("Couldn't save the agreement"), errorMessage(error)),
      },
    );
  }

  function run(action: ContractTransition) {
    transition.mutate(
      { id: contract.id, action },
      {
        onSuccess: () => {
          setConfirm(null);
          toast.success(DONE[action]);
        },
        onError: (error) => {
          setConfirm(null);
          toast.error(t("Couldn't do that"), errorMessage(error));
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-5 rounded-xl border border-line bg-panel/40 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="font-display text-lg font-medium tracking-tight text-paper">
            {contract.number}
          </h3>
          <p className="text-sm text-steel">
            {feeLine(contract)} · {termLine(contract)}
            {contract.campaign ? ` · ${contract.campaign.name}` : ""}
          </p>
        </div>
        <Badge tone={state.tone}>{state.label}</Badge>
      </div>
      <p role="status" className="text-sm text-steel">
        {state.note}
      </p>

      {editable ? (
        <div className="flex flex-col gap-4">
          <Input
            label={t("Title")}
            value={fields.title}
            maxLength={CONTRACT_TITLE_MAX}
            error={errors.title}
            onChange={(event) => set({ title: event.target.value })}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Input
              label={t("Currency")}
              value={fields.currency}
              maxLength={3}
              error={errors.currency}
              onChange={(event) => set({ currency: event.target.value.toUpperCase() })}
            />
            <Input
              label={t("Fee")}
              value={fields.amount}
              inputMode="decimal"
              placeholder={t("No fee")}
              error={errors.amount}
              onChange={(event) => set({ amount: event.target.value })}
            />
            <Input
              label={t("Starts")}
              type="date"
              value={fields.startsOn}
              onChange={(event) => set({ startsOn: event.target.value })}
            />
            <Input
              label={t("Ends")}
              type="date"
              value={fields.endsOn}
              error={errors.endsOn}
              onChange={(event) => set({ endsOn: event.target.value })}
            />
          </div>
          <p className="text-xs text-steel">
            {t(
              "The fee and the dates are kept with the contract. To put a changed fee or term into the text, write the text again from the template.",
            )}
          </p>
          {preview ? (
            <div className="rounded-lg border border-line p-5">
              <ContractText body={fields.body} />
            </div>
          ) : (
            <Textarea
              label={t("Text")}
              hint={t(
                "Write it as plain text. A line starting with # is a heading, one starting with - is a list item, and **words between stars** are bold. Parts marked {{like this}} need writing before it can be sent.",
              )}
              value={fields.body}
              rows={18}
              maxLength={CONTRACT_BODY_MAX}
              error={errors.body}
              textareaClassName="font-mono text-[13px]"
              onChange={(event) => set({ body: event.target.value })}
            />
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              disabled={!dirty || !built.ok}
              loading={update.isPending}
              onClick={save}
            >
              {t("Save")}
            </Button>
            <Button variant="secondary" onClick={() => setPreview((value) => !value)}>
              {preview ? t("Edit the text") : t("Preview as the client sees it")}
            </Button>
            <Button variant="ghost" onClick={() => setConfirm("refill")}>
              {t("Write the text again")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="max-h-[32rem] overflow-y-auto rounded-lg border border-line p-5">
          <ContractText body={contract.body} />
        </div>
      )}

      {contract.status === "ACCEPTED" ? (
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <Fact label={t("Accepted by")} value={contract.acceptedName} />
          <Fact
            label={t("Accepted on")}
            value={contract.acceptedAt ? formatDateTime(contract.acceptedAt) : null}
          />
          <Fact label={t("From internet address")} value={contract.acceptedIp} />
          <Fact
            label={t("Fingerprint of the accepted text (SHA-256)")}
            value={contract.acceptedBodyHash ? fingerprint(contract.acceptedBodyHash) : null}
            mono
          />
        </dl>
      ) : null}
      {contract.status === "DECLINED" ? (
        <div className="flex flex-col gap-1 text-sm">
          <span className="text-xs text-steel">
            {contract.declinedAt
              ? t("Declined on {dateTime}", { dateTime: formatDateTime(contract.declinedAt) })
              : t("Declined")}
          </span>
          <p dir="auto" className="whitespace-pre-line text-paper/90">
            {contract.declinedReason}
          </p>
        </div>
      ) : null}
      {contract.sentAt && contract.status !== "VOID" ? (
        <p className="text-xs text-steel">
          {t("Sent {dateTime}.", { dateTime: formatDateTime(contract.sentAt) })}
        </p>
      ) : null}

      {canManage ? (
        <div className="flex flex-wrap items-center gap-2">
          {actions.send ? (
            <Button
              variant="primary"
              disabled={dirty || unfilled.length > 0}
              onClick={() => setConfirm("send")}
            >
              {t("Send to client")}
            </Button>
          ) : null}
          {actions.withdraw ? (
            <Button variant="secondary" onClick={() => setConfirm("withdraw")}>
              {t("Withdraw to edit")}
            </Button>
          ) : null}
          {actions.void ? (
            <Button variant="ghost" onClick={() => setConfirm("void")}>
              {t("Void")}
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-steel">
          {t("A manager or admin drafts, sends and voids contracts.")}
        </p>
      )}
      {actions.send && canManage && (dirty || unfilled.length > 0) ? (
        <p className="-mt-3 text-xs text-steel">
          {unfilled.length > 0
            ? t(
                "Write the parts still marked {unfilled}, then save, before sending. The fee and dates above only reach the text when it is written again from the template.",
                { unfilled: commaList(unfilled) },
              )
            : t("Save your changes before sending.")}
        </p>
      ) : null}

      <div className="border-t border-line pt-5">
        <h4 className="mb-1 font-display text-base font-medium text-paper">
          {t("Link for {clientName}", { clientName })}
        </h4>
        {actions.link ? (
          <>
            {contract.status === "ACCEPTED" ? (
              <p className="mb-3 text-sm text-steel">
                {rich(
                  "{clientName} has accepted. A link shows them the accepted copy again, to read or print. They need no account.",
                  { clientName },
                )}
              </p>
            ) : (
              <>
                <p className="mb-3 text-sm text-steel">
                  {rich(
                    "The page shows only this agreement. {clientName} reads it and accepts by typing their full name, or declines with a reason. They need no account.",
                    { clientName },
                  )}
                </p>
                <p className="mb-3 text-xs text-steel">
                  {rich("On the page they also read: {TYPED_NAME_NOTICE}", { TYPED_NAME_NOTICE })}
                </p>
              </>
            )}
            <ShareLinkPanel
              kind="CONTRACT"
              target={{ contractId: contract.id }}
              clientName={clientName}
            />
          </>
        ) : (
          <p className="text-sm text-steel">
            {contract.status === "DRAFT"
              ? t(
                  "Send the agreement first. A draft shows the client nothing, even through a link.",
                )
              : t("This agreement can no longer be opened by the client.")}
          </p>
        )}
      </div>

      {confirm ? (
        <ConfirmDialog
          open
          onClose={() => setConfirm(null)}
          onConfirm={() => run(confirm)}
          title={CONFIRM[confirm].title}
          description={CONFIRM[confirm].text}
          confirmLabel={CONFIRM[confirm].confirm}
          tone={CONFIRM[confirm].tone}
          pending={transition.isPending}
        />
      ) : null}
    </div>
  );
}

function Fact({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string | null;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-steel">{label}</dt>
      <dd
        dir={mono && value ? "ltr" : undefined}
        className={mono ? "font-mono text-xs break-all text-app-start text-paper" : "text-paper"}
      >
        {value ?? t("Not recorded")}
      </dd>
    </div>
  );
}
