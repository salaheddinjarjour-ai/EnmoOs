import {
  ClientConnections,
  INTEGRATIONS,
  integrationStatus,
  type ClientConnectionField,
  type IntegrationDefinition,
  type IntegrationDto,
  type IntegrationSettingDto,
  type IntegrationsResponse,
} from "@enmo/shared";
import type { Config } from "../config";
import type { Deps } from "../deps";
import { parseStored } from "../lib/stored";

/*
 * GET /v1/integrations (Phase 2, unit J): the catalogue with what this server can see of each
 * service. A setting is reported as present or missing and nothing else: no value, prefix, length
 * or hash ever leaves this module, so the screen cannot leak a key it was never given.
 */

function isSet(config: Config, name: string): boolean {
  const value = (config as unknown as Readonly<Record<string, unknown>>)[name];
  return typeof value === "string" ? value.trim() !== "" : Boolean(value);
}

export function settingsOf(
  definition: IntegrationDefinition,
  config: Config,
): IntegrationSettingDto[] {
  return [
    ...definition.envKeys.map((name) => ({ name, set: isSet(config, name), optional: false })),
    ...(definition.optionalEnvKeys ?? []).map((name) => ({
      name,
      set: isSet(config, name),
      optional: true,
    })),
  ];
}

/** How many of the active clients have each id filled in. */
async function filledCounts(db: Deps["prisma"]) {
  const rows = await db.client.findMany({
    where: { archivedAt: null },
    select: { id: true, connections: true },
  });
  const counts = new Map<ClientConnectionField, number>();
  for (const row of rows) {
    const connections = parseStored(
      ClientConnections,
      row.connections,
      `Client ${row.id}.connections`,
    );
    for (const [field, value] of Object.entries(connections)) {
      if (value === undefined || value === "") continue;
      counts.set(
        field as ClientConnectionField,
        (counts.get(field as ClientConnectionField) ?? 0) + 1,
      );
    }
  }
  return { counts, total: rows.length };
}

export async function describeIntegrations(
  deps: Pick<Deps, "prisma" | "config">,
): Promise<IntegrationsResponse> {
  const { counts, total } = await filledCounts(deps.prisma);
  const items: IntegrationDto[] = INTEGRATIONS.map((definition) => {
    const settings = settingsOf(definition, deps.config);
    return {
      id: definition.id,
      name: definition.name,
      group: definition.group,
      usedFor: definition.usedFor,
      showsUpIn: [...definition.showsUpIn],
      stage: definition.stage,
      needs: [...definition.needs],
      docsUrl: definition.docsUrl,
      note: definition.note ?? null,
      status: integrationStatus(settings),
      settings,
      clientFields: definition.clientFields.map((field) => ({
        field,
        filled: counts.get(field) ?? 0,
      })),
    };
  });
  return { items, clientsTotal: total };
}
