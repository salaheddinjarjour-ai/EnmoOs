import { z } from "zod";

/*
 * The per-client ids of outside services that are only reserved so far (Phase 2, unit J). They are
 * public identifiers, never secrets: an ad account number, a chat id, a folder id. Tokens live in
 * the server's environment (see integrations.ts) or, for the live platforms, in SocialAccount.
 *
 * Each field is checked by shape and capped in length, so a typo is caught on the form and a pasted
 * token or sentence is not stored by accident.
 */

export const CLIENT_CONNECTION_FIELDS = [
  "metaAdAccountId",
  "linkedinOrganizationId",
  "tiktokAdvertiserId",
  "whatsappNumber",
  "telegramChatId",
  "googleDriveFolderId",
  "canvaBrandTemplateId",
  "elevenLabsVoiceId",
] as const;

export const ClientConnectionField = z.enum(CLIENT_CONNECTION_FIELDS);
export type ClientConnectionField = z.infer<typeof ClientConnectionField>;

/** `z.string().trim()` is an overwrite, not a transform, so these also serialise as responses. */
const id = (max: number, pattern: RegExp, message: string) =>
  z.string().trim().max(max).regex(pattern, message).optional();

const SHAPES = {
  /** `act_` and the account number, as Meta's Marketing API writes it. */
  metaAdAccountId: id(
    30,
    /^act_\d{1,25}$/,
    "Use the ad account id as Meta writes it: act_ and digits",
  ),
  /** The number, or the whole `urn:li:organization:` form copied from LinkedIn. */
  linkedinOrganizationId: id(
    60,
    /^(urn:li:organization:)?\d{1,20}$/,
    "Use the organization's number, or urn:li:organization: and the number",
  ),
  tiktokAdvertiserId: id(30, /^\d{5,25}$/, "Use the advertiser id: digits only"),
  /** International format with the country code, e.g. +97150xxxxxxx. */
  whatsappNumber: id(16, /^\+[1-9]\d{6,14}$/, "Use international format: + and the country code"),
  /** A number (groups and channels are negative) or a public @channelname. */
  telegramChatId: id(
    40,
    /^(-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/,
    "Use the chat's number, or @name for a public channel",
  ),
  googleDriveFolderId: id(
    100,
    /^[A-Za-z0-9_-]{10,100}$/,
    "Use the folder id from its link, not the whole link",
  ),
  canvaBrandTemplateId: id(
    64,
    /^[A-Za-z0-9_-]{4,64}$/,
    "Use the brand template id: letters and digits only",
  ),
  elevenLabsVoiceId: id(40, /^[A-Za-z0-9]{10,40}$/, "Use the voice id: letters and digits only"),
} satisfies Record<ClientConnectionField, z.ZodType>;

/** `Client.connections`: every field optional; a missing field means "not given". */
export const ClientConnections = z.object(SHAPES);
export type ClientConnections = z.infer<typeof ClientConnections>;

/** PUT /v1/clients/:id/connections replaces the whole object: a field left out is cleared. */
export const UpdateClientConnectionsRequest = ClientConnections;
export type UpdateClientConnectionsRequest = z.infer<typeof UpdateClientConnectionsRequest>;
