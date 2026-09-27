import type { DbClient, DbTransaction } from "@enmo/db";
import type { AlertKind } from "@enmo/shared";
import type { Deps } from "../deps";
import { dateFromIsoDate } from "../orchestrator/context";
import { EventBatch } from "../orchestrator/events";

/*
 * Weekly analyses that couldn't finish (DESIGN §F "Weekly Analyst", §G "AlertsPanel"). The Monday
 * run fires at 06:00 UTC, when usually nobody is watching, so a live `alert` alone would be lost on
 * the next reload: an Analyst that escalated, or an analyst.client job that ran out of retries, is
 * kept per client and week (AnalystFailure), and GET /dashboard/alerts lists it until a run of that
 * week finishes, with a report (storeReport clears it in its transaction) or with nothing to
 * analyse, and an `alert.resolved` then tells open pages. The next Monday's run reads the week
 * before again while it has no report (weekToComplete); for any week, the alert itself carries the
 * way to run it again (AlertDto.action, Retry analysis for MANAGER+).
 */

export type AnalystFailureKind = Extract<AlertKind, "escalated" | "failed">;

export interface AnalystFailureNote {
  clientId: string;
  /** The week's client-local Monday (YYYY-MM-DD). */
  weekOf: string;
  /** escalated: the Analyst couldn't meet its contract; failed: the job ran out of retries. */
  kind: AnalystFailureKind;
  /** The alert's words. */
  reason: string;
}

/** Error messages can be long; the reason is one line in the alerts panel. */
const DETAIL_MAX_CHARS = 200;

/** An error as one short line, for a failure's reason. */
export function failureDetail(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const line = message
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.\s]+$/u, "");
  return line.length > DETAIL_MAX_CHARS ? `${line.slice(0, DETAIL_MAX_CHARS - 1)}…` : line;
}

/**
 * Keeps the week's failure (its latest kind, reason and time) and raises the live alert. Never
 * throws: the run's own outcome is what the caller reports.
 */
export async function noteAnalystFailure(deps: Deps, note: AnalystFailureNote): Promise<void> {
  const { clientId, kind, reason } = note;
  try {
    const weekOf = dateFromIsoDate(note.weekOf);
    const failedAt = deps.clock.now();
    await deps.prisma.analystFailure.upsert({
      where: { clientId_weekOf: { clientId, weekOf } },
      create: { clientId, weekOf, kind, reason, failedAt },
      update: { kind, reason, failedAt },
    });
    await new EventBatch()
      .alert({
        kind,
        entityType: "Client",
        entityId: clientId,
        message: reason,
        clientId,
        campaignId: null,
      })
      .publish(deps);
  } catch (recordError) {
    deps.logger.error(
      { err: recordError, clientId, weekOf: note.weekOf },
      "could not record a failed weekly analysis",
    );
  }
}

/**
 * A run of the week finished: its analysis no longer needs a person. True when a failure was open,
 * so the caller announces it (analystFailureResolved) once its transaction has committed.
 */
export async function clearAnalystFailure(
  db: DbClient | DbTransaction,
  clientId: string,
  weekOf: string,
): Promise<boolean> {
  const { count } = await db.analystFailure.deleteMany({
    where: { clientId, weekOf: dateFromIsoDate(weekOf) },
  });
  return count > 0;
}

/** Tells open pages the client's failed analysis is resolved (its live alert and list row go). */
export function analystFailureResolved(events: EventBatch, clientId: string): EventBatch {
  return events.global("alert.resolved", { entityType: "Client", entityId: clientId, clientId });
}

/** clearAnalystFailure outside a transaction, announcing the resolution at once. */
export async function resolveAnalystFailure(
  deps: Deps,
  clientId: string,
  weekOf: string,
): Promise<void> {
  if (await clearAnalystFailure(deps.prisma, clientId, weekOf)) {
    await analystFailureResolved(new EventBatch(), clientId).publish(deps);
  }
}
