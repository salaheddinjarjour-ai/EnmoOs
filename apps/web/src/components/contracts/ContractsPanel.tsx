"use client";

import { rich, t } from "@/i18n";
import type { CampaignDto, ContractDto } from "@enmo/shared";
import { useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useContracts, useCreateContract } from "@/hooks/useContracts";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import {
  CONTRACT_STATE,
  EMPTY_NEW_CONTRACT,
  LAWYER_NOTE,
  buildCreateRequest,
  feeLine,
  hasApprovedPlan,
  termLine,
  type NewContractFields,
} from "./contract-model";
import { ContractEditor } from "./ContractEditor";

/*
 * A client's contracts, or one campaign's (Phase 2, unit F): the list, a form to draft another
 * from the template, and the open contract. The client page's tab shows all of a client's; a
 * campaign's thread shows the ones drafted from that campaign and drafts from its approved plan.
 * Everyone on the team can read; drafting needs contracts.manage.
 */

export function ContractsPanel({
  client,
  campaign = null,
  canDraft = true,
}: {
  client: { id: string; name: string };
  /** When set, only this campaign's contracts are listed, and new ones are drafted from its plan. */
  campaign?: CampaignDto | null;
  /** False when the client is archived: its contracts can be read but nothing new drafted. */
  canDraft?: boolean;
}) {
  const canManage = useCan("contracts.manage");
  const contracts = useContracts(campaign ? { campaignId: campaign.id } : { clientId: client.id });
  const [openId, setOpenId] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);

  const items = contracts.data ?? [];
  const selectedId = openId ?? (items.length === 1 ? (items[0]?.id ?? null) : null);
  const selected = items.find((contract) => contract.id === selectedId) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-amber-200">{LAWYER_NOTE}</p>

      {contracts.isPending ? (
        <Skeleton className="h-16 w-full" />
      ) : contracts.isError ? (
        <p role="alert" className="text-sm text-red-300">
          {errorMessage(contracts.error)}
        </p>
      ) : items.length === 0 ? (
        <p className="text-sm text-steel">
          {campaign
            ? t("No contract has been drafted for this campaign yet.")
            : t("No contract has been drafted for {client} yet.", { client: client.name })}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((contract) => (
            <ContractRow
              key={contract.id}
              contract={contract}
              open={contract.id === selectedId}
              onToggle={() => setOpenId(contract.id === selectedId ? "" : contract.id)}
            />
          ))}
        </ul>
      )}

      {selected ? (
        <ContractEditor
          key={`${selected.id}:${selected.updatedAt}`}
          contract={selected}
          clientName={client.name}
          canManage={canManage}
        />
      ) : null}

      {canManage && canDraft ? (
        drafting ? (
          <NewContractForm
            client={client}
            campaign={campaign}
            onCancel={() => setDrafting(false)}
            onCreated={(contract) => {
              setDrafting(false);
              setOpenId(contract.id);
            }}
          />
        ) : (
          <div>
            <Button variant="secondary" onClick={() => setDrafting(true)}>
              {t("Draft a contract")}
            </Button>
          </div>
        )
      ) : null}
      {!canManage ? (
        <p className="text-sm text-steel">{t("A manager or admin drafts and sends contracts.")}</p>
      ) : null}
    </div>
  );
}

function ContractRow({
  contract,
  open,
  onToggle,
}: {
  contract: ContractDto;
  open: boolean;
  onToggle: () => void;
}) {
  const state = CONTRACT_STATE[contract.status];
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className={cx(
          "flex w-full flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-start transition duration-200",
          open ? "border-paper/25 bg-paper/[0.05]" : "border-line hover:border-paper/20",
        )}
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-medium text-paper">
            {contract.number} · <UserText>{contract.title}</UserText>
          </span>
          <span className="text-xs text-steel">
            {feeLine(contract)} · {termLine(contract)}
          </span>
        </span>
        <Badge tone={state.tone}>{state.label}</Badge>
      </button>
    </li>
  );
}

function NewContractForm({
  client,
  campaign,
  onCancel,
  onCreated,
}: {
  client: { id: string; name: string };
  campaign: CampaignDto | null;
  onCancel: () => void;
  onCreated: (contract: ContractDto) => void;
}) {
  const toast = useToast();
  const create = useCreateContract();
  const campaigns = useCampaigns({ clientId: client.id });
  const [fields, setFields] = useState<NewContractFields>({
    ...EMPTY_NEW_CONTRACT,
    campaignId: campaign?.id ?? "",
  });
  const [attempted, setAttempted] = useState(false);
  const set = (change: Partial<NewContractFields>) =>
    setFields((current) => ({ ...current, ...change }));

  const built = buildCreateRequest(client.id, fields);
  const errors = attempted && !built.ok ? built.errors : {};
  const options = [
    { value: "", label: t("No campaign: a general agreement") },
    ...(campaigns.data ?? [])
      .filter(hasApprovedPlan)
      .map((entry) => ({ value: entry.id, label: entry.name })),
  ];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (!built.ok) return;
    create.mutate(built.request, {
      onSuccess: (contract) => {
        toast.success(t("Drafted {number}", { number: contract.number }));
        onCreated(contract);
      },
      onError: (error) => toast.error(t("Couldn't draft the contract"), errorMessage(error)),
    });
  }

  return (
    <form
      onSubmit={submit}
      aria-label={t("Draft a contract")}
      className="flex flex-col gap-4 rounded-xl border border-line p-5"
    >
      <h3 className="font-display text-base font-medium text-paper">{t("Draft a contract")}</h3>
      <p className="text-sm text-steel">
        {campaign
          ? rich(
              "The text is filled from {client}, the campaign's brief and its approved plan. You edit it before sending.",
              { client: <UserText>{client.name}</UserText> },
            )
          : rich(
              "The text is filled from {client}, and a campaign's approved plan if you pick one. You edit it before sending.",
              { client: <UserText>{client.name}</UserText> },
            )}
      </p>
      {campaign ? null : (
        <Select
          label={t("Campaign")}
          value={fields.campaignId}
          options={options}
          onChange={(event) => set({ campaignId: event.target.value })}
        />
      )}
      <Input
        label={t("Title")}
        hint={t("Leave empty to name it after the campaign.")}
        value={fields.title}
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
          hint={t("Empty: the campaign's start.")}
          value={fields.startsOn}
          onChange={(event) => set({ startsOn: event.target.value })}
        />
        <Input
          label={t("Ends")}
          type="date"
          hint={t("Empty: the campaign's end.")}
          value={fields.endsOn}
          error={errors.endsOn}
          onChange={(event) => set({ endsOn: event.target.value })}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" loading={create.isPending}>
          {t("Draft contract")}
        </Button>
        <Button variant="ghost" disabled={create.isPending} onClick={onCancel}>
          {t("Cancel")}
        </Button>
      </div>
    </form>
  );
}
