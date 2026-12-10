import type { Prisma } from "@enmo/db";
import {
  inferFailedStage,
  KANBAN_COLUMN_LABEL,
  KanbanColumn,
  PIPELINE_CARDS_PER_COLUMN,
  POST_STATUS_BOARD,
  postPlacement,
  type ActivePostStatus,
  type DashboardQuery,
  type PipelineDto,
  type PostDto,
} from "@enmo/shared";
import type { Deps } from "../../deps";
import type { ServiceUser } from "../actor";
import { POST_INCLUDE, toPostDto } from "../posts";
import { postInFlightScope } from "./scope";
import { viewerOf } from "../client-access";
import type { ScopedQuery } from "./scope";

/*
 * GET /v1/dashboard/pipeline (DESIGN §G "PipelineKanban"; Phase 6 unit U3): the seven kanban
 * columns in board order (postPlacement: a FAILED post counts in the column it failed in), each
 * with its count and newest PIPELINE_CARDS_PER_COLUMN cards as PostDto (services/posts.ts
 * toPostDto, per viewer), for one client or every active one. Archived campaigns and clients are
 * left out, as GET /posts leaves them out.
 *
 * A fixed number of queries whatever the board holds: the counts come from one GROUP BY on status
 * (plus the FAILED posts, whose column depends on how far they got), each column's newest card ids
 * from a light query, and every card from one findMany with POST_INCLUDE.
 */

/** The statuses DESIGN §B's board places in `column`. */
function statusesIn(column: KanbanColumn): ActivePostStatus[] {
  return (Object.keys(POST_STATUS_BOARD) as ActivePostStatus[]).filter(
    (status) => POST_STATUS_BOARD[status].column === column,
  );
}

const NEWEST_FIRST = [
  { updatedAt: "desc" },
  { id: "desc" },
] as const satisfies Prisma.PostOrderByWithRelationInput[];

/** The column each FAILED post in scope sits in (the stage inferFailedStage says it failed in). */
async function failedColumns(
  deps: Deps,
  scope: Prisma.PostWhereInput,
): Promise<Map<string, KanbanColumn>> {
  const failed = await deps.prisma.post.findMany({
    where: { ...scope, status: "FAILED" },
    select: { id: true, liveAt: true, approvedAt: true, copy: true },
  });
  return new Map(
    failed.map((post) => [post.id, postPlacement("FAILED", inferFailedStage(post)).column]),
  );
}

function columnWhere(
  scope: Prisma.PostWhereInput,
  column: KanbanColumn,
  failedIds: readonly string[],
): Prisma.PostWhereInput {
  const byStatus: Prisma.PostWhereInput = { status: { in: statusesIn(column) } };
  return {
    ...scope,
    OR: failedIds.length > 0 ? [byStatus, { id: { in: [...failedIds] } }] : [byStatus],
  };
}

export async function getPipeline(
  deps: Deps,
  user: ServiceUser,
  query: DashboardQuery & ScopedQuery,
): Promise<PipelineDto> {
  query = { ...query, viewer: await viewerOf(deps.prisma, user) };
  const scope = postInFlightScope(query);
  const [byStatus, failed, needsAttention] = await Promise.all([
    deps.prisma.post.groupBy({ by: ["status"], where: scope, _count: { _all: true } }),
    failedColumns(deps, scope),
    deps.prisma.post.count({
      where: { ...scope, OR: [{ needsAttention: true }, { status: "FAILED" }] },
    }),
  ]);

  const counts = new Map<KanbanColumn, number>(KanbanColumn.options.map((column) => [column, 0]));
  for (const row of byStatus) {
    if (row.status === "FAILED") continue;
    const { column } = POST_STATUS_BOARD[row.status];
    counts.set(column, counts.get(column)! + row._count._all);
  }
  const failedByColumn = new Map<KanbanColumn, string[]>();
  for (const [postId, column] of failed) {
    counts.set(column, counts.get(column)! + 1);
    failedByColumn.set(column, [...(failedByColumn.get(column) ?? []), postId]);
  }

  const cardIds = await Promise.all(
    KanbanColumn.options.map(async (column) =>
      counts.get(column) === 0
        ? []
        : (
            await deps.prisma.post.findMany({
              where: columnWhere(scope, column, failedByColumn.get(column) ?? []),
              orderBy: NEWEST_FIRST,
              take: PIPELINE_CARDS_PER_COLUMN,
              select: { id: true },
            })
          ).map((row) => row.id),
    ),
  );
  const allIds = cardIds.flat();
  const rows =
    allIds.length === 0
      ? []
      : await deps.prisma.post.findMany({ where: { id: { in: allIds } }, include: POST_INCLUDE });
  const cards = new Map<string, PostDto>(rows.map((row) => [row.id, toPostDto(row, user)]));

  const columns = KanbanColumn.options.map((column, index) => ({
    column,
    label: KANBAN_COLUMN_LABEL[column],
    count: counts.get(column)!,
    // A card deleted between the two reads (its campaign's cascade) is simply left out.
    cards: cardIds[index]!.flatMap((id) => {
      const card = cards.get(id);
      return card ? [card] : [];
    }),
  }));
  return {
    columns,
    total: columns.reduce((sum, column) => sum + column.count, 0),
    needsAttention,
  };
}
