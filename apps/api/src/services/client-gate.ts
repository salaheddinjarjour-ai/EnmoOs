import type { DbClient, DbTransaction } from "@enmo/db";
import { approvesVersion, reviewVersion } from "./client-review-model";
import { POST_INCLUDE, postViewOf } from "./posts";

/*
 * The client-approval gate (Phase 2, unit A). One rule: with Client.requireClientApproval on, a
 * post goes out only if the client's newest answer about the post's current version is APPROVED.
 * Everything that schedules or publishes asks here, inside its own transaction where it has one:
 * publisher.schedule before and when it commits its jobs, the publish claim, a client's answer, and
 * the switch being turned on.
 */

type Db = DbClient | DbTransaction;

export interface ClientGate {
  /** The client's approval of this version is required and isn't there. */
  owed: boolean;
  /** Their newest answer is a request for changes to this very version. */
  changesRequested: boolean;
  /** ... which nobody on the team has dealt with yet (sent on or set aside). */
  changesOpen: boolean;
}

const OPEN: ClientGate = { owed: false, changesRequested: false, changesOpen: false };

export async function clientGateOf(db: Db, postId: string): Promise<ClientGate> {
  // Most clients don't require it: one small read settles them.
  const flag = await db.post.findUnique({
    where: { id: postId },
    select: { client: { select: { requireClientApproval: true } } },
  });
  if (!flag?.client.requireClientApproval) return OPEN;

  const row = await db.post.findUniqueOrThrow({ where: { id: postId }, include: POST_INCLUDE });
  const version = reviewVersion(postViewOf(row));
  const newest = row.clientReviews[0] ?? null;
  if (approvesVersion(newest, version)) return OPEN;
  const changesRequested =
    newest?.decision === "CHANGES_REQUESTED" && newest.contentHash === version;
  return {
    owed: true,
    changesRequested,
    changesOpen: changesRequested && newest?.handledAt === null,
  };
}
