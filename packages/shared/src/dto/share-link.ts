import { z } from "zod";
import { ShareKind } from "../enums";
import { Id, IsoDateTime, NamedRef, listResponse } from "./common";

/*
 * Share links (Phase 2, Step A): a no-login link for a client, to review a campaign's posts, read
 * a report or accept a contract. The raw token is in the link only; the database keeps its sha256,
 * so it is shown once, when the link is made. Each kind has its own public page and public API
 * (units A, E and F); this file is what the team sees and manages.
 */

/** How long a new link works unless the maker says otherwise, and the most they may ask for. */
export const SHARE_LINK_DEFAULT_DAYS = 14;
export const SHARE_LINK_MAX_DAYS = 90;

/** The public page of each kind, on the web app: `/review/<token>`. */
export const SHARE_LINK_PAGE: Readonly<Record<ShareKind, string>> = {
  APPROVAL: "review",
  REPORT: "report",
  CONTRACT: "contract",
};

/** The path a client opens (the web origin goes in front of it). */
export function shareLinkPath(kind: ShareKind, token: string): string {
  return `/${SHARE_LINK_PAGE[kind]}/${encodeURIComponent(token)}`;
}

/** A link's token as it travels: base64url of 32 random bytes. */
export const ShareToken = z
  .string()
  .min(20)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);
export type ShareToken = z.infer<typeof ShareToken>;

export const ShareTokenParams = z.object({ token: ShareToken });
export type ShareTokenParams = z.infer<typeof ShareTokenParams>;

export const ShareLinkState = z.enum(["ACTIVE", "EXPIRED", "REVOKED"]);
export type ShareLinkState = z.infer<typeof ShareLinkState>;

export const ShareLinkDto = z.object({
  id: Id,
  kind: ShareKind,
  client: NamedRef,
  /** What it opens: the campaign (APPROVAL), the report or the contract. */
  campaignId: Id.nullable(),
  reportId: Id.nullable(),
  contractId: Id.nullable(),
  /** Who it was made for; the team sees it, the client doesn't. */
  label: z.string(),
  state: ShareLinkState,
  expiresAt: IsoDateTime,
  revokedAt: IsoDateTime.nullable(),
  lastOpenedAt: IsoDateTime.nullable(),
  openCount: z.int().nonnegative(),
  createdBy: NamedRef.nullable(),
  createdAt: IsoDateTime,
});
export type ShareLinkDto = z.infer<typeof ShareLinkDto>;

/** POST /v1/share-links: exactly the target its kind needs. */
export const CreateShareLinkRequest = z
  .object({
    kind: ShareKind,
    campaignId: Id.optional(),
    reportId: Id.optional(),
    contractId: Id.optional(),
    /** Required: the team tells links apart by it (and revokes the right one). */
    label: z.string().trim().min(1, "Say who the link is for").max(120),
    expiresInDays: z.int().min(1).max(SHARE_LINK_MAX_DAYS).default(SHARE_LINK_DEFAULT_DAYS),
  })
  .refine(
    (body) =>
      (body.kind === "APPROVAL" && body.campaignId && !body.reportId && !body.contractId) ||
      (body.kind === "REPORT" && body.reportId && !body.campaignId && !body.contractId) ||
      (body.kind === "CONTRACT" && body.contractId && !body.campaignId && !body.reportId),
    {
      message:
        "A review link names a campaign, a report link a report and a contract link a contract",
    },
  );
export type CreateShareLinkRequest = z.infer<typeof CreateShareLinkRequest>;
export type CreateShareLinkInput = z.input<typeof CreateShareLinkRequest>;

/** The link and, this once, the token and the path to hand to the client. */
export const CreateShareLinkResponse = z.object({
  link: ShareLinkDto,
  token: ShareToken,
  path: z.string(),
});
export type CreateShareLinkResponse = z.infer<typeof CreateShareLinkResponse>;

/** GET /v1/share-links: newest first; any of the filters narrows it. */
export const ShareLinkListQuery = z.object({
  clientId: Id.optional(),
  kind: ShareKind.optional(),
  campaignId: Id.optional(),
  reportId: Id.optional(),
  contractId: Id.optional(),
});
export type ShareLinkListQuery = z.infer<typeof ShareLinkListQuery>;

export const ShareLinkListResponse = listResponse(ShareLinkDto);
export type ShareLinkListResponse = z.infer<typeof ShareLinkListResponse>;

/**
 * What every public page shows about who it is from and for, whatever the kind. Nothing here
 * identifies a teammate or another client.
 */
export const PublicLinkHeader = z.object({
  kind: ShareKind,
  clientName: z.string(),
  clientLogoUrl: z.string().nullable(),
  expiresAt: IsoDateTime,
});
export type PublicLinkHeader = z.infer<typeof PublicLinkHeader>;
