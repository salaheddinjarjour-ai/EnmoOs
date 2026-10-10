import { z } from "zod";
import { IntegrationGroup, IntegrationStage, IntegrationStatus } from "../integrations";
import { ClientConnectionField } from "./client-connections";

/*
 * GET /v1/integrations (Phase 2, unit J): the catalogue (integrations.ts) with what the server can
 * see of each service. A setting is reported only as present or missing: never its value, a
 * prefix, a length or a hash.
 */

export const IntegrationSettingDto = z.object({
  /** The server environment key, e.g. META_APP_ID. */
  name: z.string(),
  set: z.boolean(),
  /** True for a setting the service can use but does not need. */
  optional: z.boolean(),
});
export type IntegrationSettingDto = z.infer<typeof IntegrationSettingDto>;

export const IntegrationClientFieldDto = z.object({
  field: ClientConnectionField,
  /** How many active clients have this id filled in. */
  filled: z.number().int().nonnegative(),
});
export type IntegrationClientFieldDto = z.infer<typeof IntegrationClientFieldDto>;

export const IntegrationDto = z.object({
  id: z.string(),
  name: z.string(),
  group: IntegrationGroup,
  usedFor: z.string(),
  showsUpIn: z.array(z.string()),
  stage: IntegrationStage,
  needs: z.array(z.string()),
  docsUrl: z.string(),
  note: z.string().nullable(),
  status: IntegrationStatus,
  settings: z.array(IntegrationSettingDto),
  clientFields: z.array(IntegrationClientFieldDto),
});
export type IntegrationDto = z.infer<typeof IntegrationDto>;

export const IntegrationsResponse = z.object({
  items: z.array(IntegrationDto),
  /** Active clients, the denominator for each `filled`. */
  clientsTotal: z.number().int().nonnegative(),
});
export type IntegrationsResponse = z.infer<typeof IntegrationsResponse>;
