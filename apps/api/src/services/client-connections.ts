import type { DbClient } from "@enmo/db";
import { AUDIT_ACTIONS, ClientConnections } from "@enmo/shared";
import { conflict, notFound } from "../lib/errors";
import { parseStored } from "../lib/stored";
import {
  auditChange,
  AUDITED_ENTITY,
  isPrismaError,
  requireEditableClient,
  type Actor,
} from "./clients";

/*
 * A client's own ids at services that are only reserved so far (Phase 2, unit J): the Meta ad
 * account, a WhatsApp number, a Drive folder. Ids, never secrets. The whole object is replaced on
 * each save, so a field left out is cleared, and every save leaves one audit row.
 */

export async function getClientConnections(db: DbClient, id: string): Promise<ClientConnections> {
  const row = await db.client.findUnique({
    where: { id },
    select: { id: true, connections: true },
  });
  if (!row) throw notFound("Client");
  return parseStored(ClientConnections, row.connections, `Client ${row.id}.connections`);
}

/** The fields whose value differs between two objects, in a stable order. */
export function changedConnectionFields(before: ClientConnections, after: ClientConnections) {
  const fields = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<
    keyof ClientConnections
  >;
  return [...fields].filter((field) => before[field] !== after[field]).sort();
}

export async function replaceClientConnections(
  db: DbClient,
  id: string,
  connections: ClientConnections,
  actor: Actor,
): Promise<ClientConnections> {
  return db.$transaction(async (tx) => {
    await requireEditableClient(tx, id);
    const before = await tx.client.findUnique({
      where: { id },
      select: { id: true, connections: true },
    });
    if (!before) throw notFound("Client");
    const previous = parseStored(ClientConnections, before.connections, `Client ${id}.connections`);
    try {
      await tx.client.update({ where: { id, archivedAt: null }, data: { connections } });
    } catch (error) {
      // An archive landing between the check above and this write.
      if (isPrismaError(error, "P2025")) {
        throw conflict("This client is archived and can no longer be changed");
      }
      throw error;
    }
    await auditChange(
      tx,
      actor,
      AUDIT_ACTIONS.clientConnections,
      { type: AUDITED_ENTITY.client, id },
      { fields: changedConnectionFields(previous, connections) },
    );
    return connections;
  });
}
