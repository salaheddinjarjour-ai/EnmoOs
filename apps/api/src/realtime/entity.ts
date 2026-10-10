import { GLOBAL_CHANNEL, type Phase2Entity } from "@enmo/shared";
import type { Deps } from "../deps";

/**
 * Tells open screens that one of a client's Phase 2 entities changed (`entity.updated`, global).
 * Call it after the change is committed; like every realtime publish it never fails the caller.
 */
export function entityUpdated(
  deps: Pick<Deps, "realtime">,
  entity: Phase2Entity,
  subject: { id: string; clientId?: string | null; campaignId?: string | null },
): Promise<void> {
  return deps.realtime.publish(GLOBAL_CHANNEL, "entity.updated", {
    entity,
    id: subject.id,
    clientId: subject.clientId ?? null,
    campaignId: subject.campaignId ?? null,
  });
}
