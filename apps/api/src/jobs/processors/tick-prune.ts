import { DAY_MS } from "../../lib/clock";
import { pruneSystemEvents } from "../../services/health/system-events";
import type { JobProcessor } from "../types";

/** Realtime events are only needed for Last-Event-ID replay; a week covers any reconnect. */
export const REALTIME_EVENT_RETENTION_MS = 7 * DAY_MS;

/**
 * tick.prune, daily (DESIGN §D): deletes RealtimeEvent rows older than 7 days, Session rows
 * past expiresAt (sign-in only clears the signing-in user's own), and design sessions that are
 * over: past their time, revoked, or never entered once their link expired. SystemEvent rows go
 * after 30 days (services/health/system-events.ts).
 */
export const tickPruneProcessor: JobProcessor = async (_job, deps) => {
  const now = deps.clock.now();
  const [events, sessions, designSessions, systemEvents] = await Promise.all([
    deps.prisma.realtimeEvent.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - REALTIME_EVENT_RETENTION_MS) } },
    }),
    deps.prisma.session.deleteMany({ where: { expiresAt: { lt: now } } }),
    deps.prisma.designSession.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: now } },
          { revokedAt: { not: null } },
          { enteredAt: null, enterExpiresAt: { lt: now } },
        ],
      },
    }),
    pruneSystemEvents(deps, now),
  ]);
  const report = {
    realtimeEvents: events.count,
    sessions: sessions.count,
    designSessions: designSessions.count,
    systemEvents,
  };
  if (events.count + sessions.count + designSessions.count + systemEvents > 0) {
    deps.logger.info(report, "pruned expired rows");
  }
  return report;
};
