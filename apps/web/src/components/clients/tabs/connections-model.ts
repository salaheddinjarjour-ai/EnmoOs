import { t, tMessage } from "@/i18n";
import {
  CLIENT_CONNECTION_FIELDS,
  ClientConnections,
  type ClientConnectionField,
  type IntegrationDefinition,
  type UpdateClientConnectionsRequest,
} from "@enmo/shared";
import { INTEGRATIONS } from "@/i18n/shared";

/*
 * The Connections tab's form logic: a draft of text boxes (every field a string) turned into the
 * request, checked with the same shapes the API enforces so a typo is caught before it is sent.
 */

export type ConnectionsDraft = Record<ClientConnectionField, string>;

export function toDraft(connections: ClientConnections): ConnectionsDraft {
  return Object.fromEntries(
    CLIENT_CONNECTION_FIELDS.map((field) => [field, connections[field] ?? ""]),
  ) as ConnectionsDraft;
}

/** Blank boxes are left out, so saving clears them. */
export function draftToRequest(draft: ConnectionsDraft): UpdateClientConnectionsRequest {
  const request: Record<string, string> = {};
  for (const field of CLIENT_CONNECTION_FIELDS) {
    const value = draft[field].trim();
    if (value !== "") request[field] = value;
  }
  return request;
}

/** The first problem with each filled box, in the shape's own words. */
export function draftErrors(
  draft: ConnectionsDraft,
): Partial<Record<ClientConnectionField, string>> {
  const errors: Partial<Record<ClientConnectionField, string>> = {};
  for (const field of CLIENT_CONNECTION_FIELDS) {
    const value = draft[field].trim();
    if (value === "") continue;
    const result = ClientConnections.shape[field].safeParse(value);
    if (result.success) continue;
    const [issue] = result.error.issues;
    errors[field] = issue ? tMessage(issue.message) : t("Not a valid id");
  }
  return errors;
}

export function isDirty(draft: ConnectionsDraft, saved: ConnectionsDraft): boolean {
  return CLIENT_CONNECTION_FIELDS.some((field) => draft[field].trim() !== saved[field].trim());
}

/** The catalogue's services that keep an id per client, in catalogue order, with those fields. */
export interface ConnectionRow {
  integration: IntegrationDefinition;
  fields: ClientConnectionField[];
}

export function connectionRows(): ConnectionRow[] {
  return INTEGRATIONS.filter((integration) => integration.clientFields.length > 0).map(
    (integration) => ({ integration, fields: [...integration.clientFields] }),
  );
}

/**
 * The ids a media plan names under "Apply in this account" (applyAccountsFor in the shared
 * package): the Meta ad account and the TikTok advertiser. Every other id is only reserved.
 */
const USED_IN_MEDIA_PLANS: ReadonlySet<ClientConnectionField> = new Set([
  "metaAdAccountId",
  "tiktokAdvertiserId",
]);

/** The rows with an id something already shows, and the rows that are only a place kept for later. */
export function splitConnectionRows(rows: readonly ConnectionRow[]): {
  inUse: ConnectionRow[];
  reserved: ConnectionRow[];
} {
  const inUse: ConnectionRow[] = [];
  const reserved: ConnectionRow[] = [];
  for (const row of rows) {
    (row.fields.some((field) => USED_IN_MEDIA_PLANS.has(field)) ? inUse : reserved).push(row);
  }
  return { inUse, reserved };
}
