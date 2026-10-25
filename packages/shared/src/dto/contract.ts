import { z } from "zod";
import { ContractStatus } from "../enums";
import { Id, IsoDate, IsoDateTime, NamedRef, VerbatimText, listResponse } from "./common";
import { PublicLinkHeader } from "./share-link";

/*
 * Contracts (Phase 2, unit F): an agreement per client that a manager drafts and sends by private
 * link. A draft is edited freely; sending freezes its text, and a change after that is a new
 * version (withdraw to draft, edit, send again). The client reads it on /contract/<token> and
 * accepts it by typing their name: that is a typed-name acceptance, not a qualified electronic
 * signature. The accepted copy keeps exactly the text the client saw, as a hash that is also the
 * page's `version`. DRAFT and VOID contracts are never shown to a client.
 */

export const CONTRACT_TITLE_MAX = 160;
export const CONTRACT_BODY_MAX = 60_000;
/** The fee column is a 32-bit integer of minor units. */
export const CONTRACT_AMOUNT_MAX_MINOR = 2_000_000_000;
export const SIGNER_NAME_MIN = 2;
export const SIGNER_NAME_MAX = 120;

/** What accepting means, in the words both the team's screens and the client's page use. */
export const TYPED_NAME_NOTICE =
  "Accepting means typing your full name and choosing I agree. ENMO keeps your name, the time, your internet address and the exact text you read. It is a typed-name acceptance, not a qualified electronic signature.";

/** sha256 hex of the body: the `version` of what a client is looking at, and the accepted hash. */
export const ContractVersion = z.string().regex(/^[0-9a-f]{64}$/);

/** "USD", "SAR": three capital letters, folded to capitals when typed in lower case. */
export const ContractCurrency = z
  .string()
  .trim()
  .overwrite((value) => value.toUpperCase())
  .regex(/^[A-Z]{3}$/, "Use a three-letter currency code, like USD");

const AmountMinor = z.int().min(0).max(CONTRACT_AMOUNT_MAX_MINOR);

/** Decimal places a currency's minor unit has: 2 for USD, 0 for JPY, 3 for KWD. */
export function currencyDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
        .maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

/** "USD 2,500.00": the code rather than a symbol, so a contract never reads two ways. */
export function formatContractMoney(amountMinor: number, currency: string): string {
  const digits = currencyDigits(currency);
  const major = (amountMinor / 10 ** digits).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${currency} ${major}`;
}

/**
 * What a person typed as an amount ("2,500", "2500.50") in minor units; null when it isn't an
 * amount, has more decimals than the currency has, or is above the most a contract may name.
 */
export function parseMajorAmount(text: string, currency: string): number | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text.replace(/[\s,]/g, ""));
  if (!match) return null;
  const digits = currencyDigits(currency);
  const fraction = match[2] ?? "";
  if (fraction.length > digits) return null;
  const minor = Number(match[1]) * 10 ** digits + Number(fraction.padEnd(digits, "0") || "0");
  return Number.isSafeInteger(minor) && minor <= CONTRACT_AMOUNT_MAX_MINOR ? minor : null;
}

/** An amount in minor units as a person types it back into a form ("2500.00"). */
export function formatMajorAmount(amountMinor: number, currency: string): string {
  const digits = currencyDigits(currency);
  return (amountMinor / 10 ** digits).toFixed(digits);
}

export const ContractDto = z.object({
  id: Id,
  /** "ENMO-2026-0007": printed on the document, unique. */
  number: z.string(),
  client: NamedRef,
  campaign: NamedRef.nullable(),
  /** The approved plan it was drafted from. */
  taskGraphId: Id.nullable(),
  title: z.string(),
  status: ContractStatus,
  /** Markdown; frozen from the moment it is sent. */
  body: z.string(),
  /** sha256 of `body`: what a client who opens it now would be accepting. */
  bodyHash: ContractVersion,
  currency: z.string(),
  amountMinor: z.int().nullable(),
  startsOn: IsoDate.nullable(),
  endsOn: IsoDate.nullable(),
  sentAt: IsoDateTime.nullable(),
  acceptedAt: IsoDateTime.nullable(),
  acceptedName: z.string().nullable(),
  acceptedIp: z.string().nullable(),
  /** sha256 of the body the client accepted; equals `bodyHash` for ever after. */
  acceptedBodyHash: ContractVersion.nullable(),
  declinedAt: IsoDateTime.nullable(),
  declinedReason: z.string().nullable(),
  createdBy: NamedRef.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type ContractDto = z.infer<typeof ContractDto>;

export const ContractListQuery = z.object({
  clientId: Id.optional(),
  campaignId: Id.optional(),
  status: ContractStatus.optional(),
});
export type ContractListQuery = z.infer<typeof ContractListQuery>;

export const ContractListResponse = listResponse(ContractDto);
export type ContractListResponse = z.infer<typeof ContractListResponse>;

const termsOrdered = (terms: { startsOn?: string | null; endsOn?: string | null }) =>
  !terms.startsOn || !terms.endsOn || terms.startsOn <= terms.endsOn;
const TERMS_ORDER_ISSUE = {
  message: "The end date can't be before the start date",
  path: ["endsOn"],
};

/**
 * POST /v1/contracts: drafts a contract for a client, filled from the template. With a campaign
 * it uses that campaign's approved plan (its deliverables and dates); without one it is a general
 * agreement. The term defaults to the campaign's window.
 */
export const CreateContractRequest = z
  .object({
    clientId: Id,
    campaignId: Id.optional(),
    title: z.string().trim().min(1).max(CONTRACT_TITLE_MAX).optional(),
    currency: ContractCurrency.default("USD"),
    amountMinor: AmountMinor.nullable().default(null),
    startsOn: IsoDate.nullable().optional(),
    endsOn: IsoDate.nullable().optional(),
  })
  .refine(termsOrdered, TERMS_ORDER_ISSUE);
export type CreateContractRequest = z.infer<typeof CreateContractRequest>;
export type CreateContractInput = z.input<typeof CreateContractRequest>;

/** PATCH /v1/contracts/:id: a draft only. Anything sent is final; withdraw it to edit. */
export const UpdateContractRequest = z
  .object({
    title: z.string().trim().min(1).max(CONTRACT_TITLE_MAX).optional(),
    body: z.string().trim().min(1).max(CONTRACT_BODY_MAX).optional(),
    currency: ContractCurrency.optional(),
    amountMinor: AmountMinor.nullable().optional(),
    startsOn: IsoDate.nullable().optional(),
    endsOn: IsoDate.nullable().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "Nothing to change",
  })
  .refine(termsOrdered, TERMS_ORDER_ISSUE);
export type UpdateContractRequest = z.infer<typeof UpdateContractRequest>;
export type UpdateContractInput = z.input<typeof UpdateContractRequest>;

/* ─── the client's page ─────────────────────────────────────────────────────────────────────── */

/** A client sees a contract that was sent, and what became of it; never a draft or a void one. */
export const PublicContractStatus = z.enum(["SENT", "ACCEPTED", "DECLINED"]);
export type PublicContractStatus = z.infer<typeof PublicContractStatus>;

export const PublicContract = z.object({
  number: z.string(),
  title: z.string(),
  status: PublicContractStatus,
  body: z.string(),
  /** Names the text the client is looking at; sent back with an acceptance. */
  version: ContractVersion,
  sentAt: IsoDateTime.nullable(),
  acceptedAt: IsoDateTime.nullable(),
  acceptedName: z.string().nullable(),
  declinedAt: IsoDateTime.nullable(),
  declinedReason: z.string().nullable(),
});
export type PublicContract = z.infer<typeof PublicContract>;

/** GET /v1/public/contract/:token: nothing about the team, other clients or other contracts. */
export const PublicContractResponse = z.object({
  header: PublicLinkHeader,
  contract: PublicContract,
});
export type PublicContractResponse = z.infer<typeof PublicContractResponse>;

/** Any string: a malformed token gets the same 404 as an unknown one. */
export const PublicContractParams = z.object({ token: z.string().min(1).max(256) });
export type PublicContractParams = z.infer<typeof PublicContractParams>;

/**
 * POST /v1/public/contract/:token/accept. `version` is the one the page showed: when the text has
 * changed since, the acceptance is refused (409) rather than landing on text the client never read.
 */
export const AcceptContractRequest = z.object({
  name: z.string().trim().min(SIGNER_NAME_MIN).max(SIGNER_NAME_MAX),
  version: ContractVersion,
  agree: z.literal(true),
});
export type AcceptContractRequest = z.infer<typeof AcceptContractRequest>;

/** POST /v1/public/contract/:token/decline: the reason is kept word for word. */
export const DeclineContractRequest = z.object({
  reason: VerbatimText,
  version: ContractVersion.optional(),
});
export type DeclineContractRequest = z.infer<typeof DeclineContractRequest>;
