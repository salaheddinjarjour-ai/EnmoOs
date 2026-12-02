import { t } from "@/i18n";
import {
  CONTRACT_BODY_MAX,
  CONTRACT_TITLE_MAX,
  SIGNER_NAME_MAX,
  SIGNER_NAME_MIN,
  formatContractMoney,
  formatMajorAmount,
  parseMajorAmount,
  type CampaignDto,
  type ContractDto,
  type ContractStatus,
  type CreateContractInput,
  type UpdateContractInput,
} from "@enmo/shared";
import type { BadgeTone } from "@/components/ui/Badge";

/*
 * What the contract screens decide, as pure functions (Phase 2, unit F): how a contract in each
 * state is labelled and what can be done to it, the fee and term in words, and the forms' fields
 * turned into requests. The text is frozen by the API from the moment it is sent; this only keeps
 * the buttons honest.
 */

export const LAWYER_NOTE = t(
  "This is a starting template, not legal advice. Have a lawyer check the text before you send it.",
);

export const CONTRACT_STATE: Readonly<
  Record<ContractStatus, { label: string; tone: BadgeTone; note: string }>
> = {
  DRAFT: {
    label: t("Draft"),
    tone: "muted",
    note: t("Only the team can see a draft. Edit it as much as you like, then send it."),
  },
  SENT: {
    label: t("Sent"),
    tone: "warning",
    note: t(
      "Waiting for the client. The text is frozen. To change it, withdraw it, edit and send it again.",
    ),
  },
  ACCEPTED: {
    label: t("Accepted"),
    tone: "positive",
    note: t("Accepted by the client. This record can't be changed or removed."),
  },
  DECLINED: {
    label: t("Declined"),
    tone: "negative",
    note: t("The client declined. Withdraw it to change the text and send it again, or void it."),
  },
  VOID: { label: t("Void"), tone: "muted", note: t("Ended. It can't be sent or accepted.") },
};

export interface ContractActions {
  edit: boolean;
  send: boolean;
  withdraw: boolean;
  void: boolean;
  /** Making a link for the client is only worth it once there is something to read. */
  link: boolean;
}

export function contractActions(status: ContractStatus): ContractActions {
  return {
    edit: status === "DRAFT",
    send: status === "DRAFT",
    withdraw: status === "SENT" || status === "DECLINED",
    void: status === "DRAFT" || status === "SENT" || status === "DECLINED",
    link: status === "SENT" || status === "ACCEPTED",
  };
}

const MONTHS = [
  t("Jan"),
  t("Feb"),
  t("Mar"),
  t("Apr"),
  t("May"),
  t("Jun"),
  t("Jul"),
  t("Aug"),
  t("Sep"),
  t("Oct"),
  t("Nov"),
  t("Dec"),
];

/** "2027-02-08" as "8 Feb 2027". */
export function formatTermDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const name = MONTHS[(month ?? 0) - 1];
  return name && day && year ? `${day} ${name} ${year}` : isoDate;
}

export function feeLine(contract: Pick<ContractDto, "amountMinor" | "currency">): string {
  return contract.amountMinor === null
    ? t("No fee named")
    : formatContractMoney(contract.amountMinor, contract.currency);
}

export function termLine(contract: Pick<ContractDto, "startsOn" | "endsOn">): string {
  const { startsOn, endsOn } = contract;
  if (startsOn && endsOn)
    return t("{termDate} to {termDate2}", {
      termDate: formatTermDate(startsOn),
      termDate2: formatTermDate(endsOn),
    });
  if (startsOn) return t("From {termDate}", { termDate: formatTermDate(startsOn) });
  if (endsOn) return t("Until {termDate}", { termDate: formatTermDate(endsOn) });
  return t("No term set");
}

/** The parts of a draft still marked {{like this}}; the API won't send it until they are written. */
export function unfilledParts(body: string): string[] {
  return [...new Set(body.match(/\{\{[^{}]*\}\}/g) ?? [])];
}

/** Campaigns whose plan has been approved, so a contract can be drafted from it. */
const PLAN_APPROVED: ReadonlySet<CampaignDto["status"]> = new Set([
  "PRODUCING",
  "ACTIVE",
  "COMPLETED",
]);

export function hasApprovedPlan(campaign: Pick<CampaignDto, "status">): boolean {
  return PLAN_APPROVED.has(campaign.status);
}

/* ─── the team's forms ──────────────────────────────────────────────────────────────────────── */

type FieldErrors = Partial<Record<"title" | "currency" | "amount" | "endsOn" | "body", string>>;

const CURRENCY_ERROR = t("Use a three-letter currency code, like USD");

/** `amount` is as typed ("2,500"); empty means the contract names no fee. */
function parseAmount(text: string, currency: string): number | null | "invalid" {
  if (!text.trim()) return null;
  return parseMajorAmount(text, currency) ?? "invalid";
}

const AMOUNT_ERROR = t("Type an amount like 2500 or 2,500.50, in the currency's own units");

function termError(startsOn: string, endsOn: string): string | undefined {
  return startsOn && endsOn && startsOn > endsOn
    ? t("The end date can't be before the start date")
    : undefined;
}

export interface NewContractFields {
  campaignId: string;
  title: string;
  currency: string;
  amount: string;
  startsOn: string;
  endsOn: string;
}

export const EMPTY_NEW_CONTRACT: NewContractFields = {
  campaignId: "",
  title: "",
  currency: "USD",
  amount: "",
  startsOn: "",
  endsOn: "",
};

export type FormResult<T> = { ok: true; request: T } | { ok: false; errors: FieldErrors };

/**
 * POST /contracts from the new-contract form. A date left empty takes the campaign's window
 * (the API fills it), so only a date that was typed is sent.
 */
export function buildCreateRequest(
  clientId: string,
  fields: NewContractFields,
): FormResult<CreateContractInput> {
  const currency = fields.currency.trim().toUpperCase();
  const errors: FieldErrors = {};
  if (!/^[A-Z]{3}$/.test(currency)) errors.currency = CURRENCY_ERROR;
  const amountMinor = errors.currency ? null : parseAmount(fields.amount, currency);
  if (amountMinor === "invalid") errors.amount = AMOUNT_ERROR;
  if (fields.title.trim().length > CONTRACT_TITLE_MAX) {
    errors.title = t("Keep the title under {CONTRACT_TITLE_MAX} characters", {
      CONTRACT_TITLE_MAX,
    });
  }
  const endsOn = termError(fields.startsOn, fields.endsOn);
  if (endsOn) errors.endsOn = endsOn;
  if (Object.keys(errors).length > 0 || amountMinor === "invalid") return { ok: false, errors };

  return {
    ok: true,
    request: {
      clientId,
      ...(fields.campaignId ? { campaignId: fields.campaignId } : {}),
      ...(fields.title.trim() ? { title: fields.title.trim() } : {}),
      currency,
      amountMinor,
      ...(fields.startsOn ? { startsOn: fields.startsOn } : {}),
      ...(fields.endsOn ? { endsOn: fields.endsOn } : {}),
    },
  };
}

export interface DraftFields {
  title: string;
  body: string;
  currency: string;
  amount: string;
  startsOn: string;
  endsOn: string;
}

export function draftFields(contract: ContractDto): DraftFields {
  return {
    title: contract.title,
    body: contract.body,
    currency: contract.currency,
    amount:
      contract.amountMinor === null
        ? ""
        : formatMajorAmount(contract.amountMinor, contract.currency),
    startsOn: contract.startsOn ?? "",
    endsOn: contract.endsOn ?? "",
  };
}

/** PATCH /contracts/:id with only what changed; `request` is null when nothing did. */
export function buildUpdateRequest(
  contract: ContractDto,
  fields: DraftFields,
): FormResult<UpdateContractInput | null> {
  const errors: FieldErrors = {};
  const title = fields.title.trim();
  const body = fields.body.trim();
  const currency = fields.currency.trim().toUpperCase();
  if (!title) errors.title = t("A contract needs a title");
  else if (title.length > CONTRACT_TITLE_MAX) {
    errors.title = t("Keep the title under {CONTRACT_TITLE_MAX} characters", {
      CONTRACT_TITLE_MAX,
    });
  }
  if (!body) errors.body = t("The text can't be empty");
  else if (body.length > CONTRACT_BODY_MAX) errors.body = t("The text is too long");
  if (!/^[A-Z]{3}$/.test(currency)) errors.currency = CURRENCY_ERROR;
  const amountMinor = errors.currency ? null : parseAmount(fields.amount, currency);
  if (amountMinor === "invalid") errors.amount = AMOUNT_ERROR;
  const endsOn = termError(fields.startsOn, fields.endsOn);
  if (endsOn) errors.endsOn = endsOn;
  if (Object.keys(errors).length > 0 || amountMinor === "invalid") return { ok: false, errors };

  // The stored text (the template's) ends with a newline and the form compares it trimmed: an
  // untouched draft has to read as unchanged, or Send stays off with "Save your changes".
  const request: UpdateContractInput = {
    ...(title !== contract.title.trim() ? { title } : {}),
    ...(body !== contract.body.trim() ? { body } : {}),
    ...(currency !== contract.currency ? { currency } : {}),
    ...(amountMinor !== contract.amountMinor ? { amountMinor } : {}),
    ...((fields.startsOn || null) !== contract.startsOn
      ? { startsOn: fields.startsOn || null }
      : {}),
    ...((fields.endsOn || null) !== contract.endsOn ? { endsOn: fields.endsOn || null } : {}),
  };
  return { ok: true, request: Object.keys(request).length > 0 ? request : null };
}

/* ─── the client's page ─────────────────────────────────────────────────────────────────────── */

/** Why the typed name can't be used to accept yet; null when it can. */
export function signerNameError(name: string): string | null {
  const typed = name.trim();
  if (typed.length < SIGNER_NAME_MIN) return t("Type your full name to accept");
  if (typed.length > SIGNER_NAME_MAX)
    return t("Keep your name under {SIGNER_NAME_MAX} characters", { SIGNER_NAME_MAX });
  return null;
}

/** A sha256 in groups of eight, short enough to read out and still enough to compare. */
export function fingerprint(hash: string): string {
  return (hash.match(/.{1,8}/g) ?? []).join(" ");
}
