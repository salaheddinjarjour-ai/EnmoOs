import {
  KANBAN_COLUMN_LABEL,
  KanbanColumn,
  type DashboardQuery,
  type PipelineDto,
} from "@enmo/shared";
import type { Deps } from "../../deps";
import type { ServiceUser } from "../actor";

/*
 * GET /v1/dashboard/pipeline (DESIGN §G "PipelineKanban"; Phase 6 unit U3): the seven kanban
 * columns in board order (postPlacement: a FAILED post counts in the column it failed in), each
 * with its count and newest PIPELINE_CARDS_PER_COLUMN cards as PostDto (services/posts.ts
 * toPostDto, per viewer), for one client or every active one. Archived campaigns and clients are
 * left out, as GET /posts leaves them out.
 *
 * Phase 6 Step A stub: the signature is final; until U3 fills it, an empty board.
 */
export function getPipeline(
  _deps: Deps,
  _user: ServiceUser,
  _query: DashboardQuery,
): Promise<PipelineDto> {
  return Promise.resolve({
    columns: KanbanColumn.options.map((column) => ({
      column,
      label: KANBAN_COLUMN_LABEL[column],
      count: 0,
      cards: [],
    })),
    total: 0,
    needsAttention: 0,
  });
}
