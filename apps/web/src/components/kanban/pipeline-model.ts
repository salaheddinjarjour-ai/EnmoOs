import {
  KanbanColumn,
  PIPELINE_CARDS_PER_COLUMN,
  type PipelineColumnDto,
  type PipelineDto,
  type PostDto,
  type PostUpdatedPayload,
} from "@enmo/shared";
import { KANBAN_COLUMN_LABEL } from "@/i18n/shared";
import { patchPost } from "@/lib/realtime-events";

/*
 * The Overview board's data (GET /dashboard/pipeline) as the kanban and the live stream use
 * it: each column's count covers every post in it, its cards only the newest
 * PIPELINE_CARDS_PER_COLUMN, most recently updated first.
 */

const flagged = (post: Pick<PostDto, "needsAttention" | "failed">) =>
  post.needsAttention || post.failed;

/**
 * Applies a post.updated to a cached board at once: the card takes the new status and pill and,
 * when its column changed, moves to the front of the new one (it is now the most recently
 * updated), with both counts following. A post the board has no card for is left to the refetch
 * the same event triggers, which alone knows where it belongs.
 */
export function patchPipeline(pipeline: PipelineDto, update: PostUpdatedPayload): PipelineDto {
  const from = pipeline.columns.find((column) =>
    column.cards.some((card) => card.id === update.postId),
  );
  const before = from?.cards.find((card) => card.id === update.postId);
  if (!from || !before) return pipeline;
  const after = patchPost(before, update);

  const columns = pipeline.columns.map((column): PipelineColumnDto => {
    if (after.column === from.column) {
      return column === from
        ? { ...column, cards: column.cards.map((card) => (card.id === after.id ? after : card)) }
        : column;
    }
    if (column === from) {
      return {
        ...column,
        count: Math.max(0, column.count - 1),
        cards: column.cards.filter((card) => card.id !== after.id),
      };
    }
    if (column.column === after.column) {
      return {
        ...column,
        count: column.count + 1,
        cards: [after, ...column.cards].slice(0, PIPELINE_CARDS_PER_COLUMN),
      };
    }
    return column;
  });

  const attentionDelta = Number(flagged(after)) - Number(flagged(before));
  return {
    ...pipeline,
    columns,
    needsAttention: Math.max(0, pipeline.needsAttention + attentionDelta),
  };
}

/** The seven columns in board order, whatever order (or gaps) the response has. */
export function boardColumns(pipeline: PipelineDto): PipelineColumnDto[] {
  return KanbanColumn.options.map(
    (column) =>
      pipeline.columns.find((candidate) => candidate.column === column) ?? {
        column,
        label: KANBAN_COLUMN_LABEL[column],
        count: 0,
        cards: [],
      },
  );
}

/** Every card on the board, for finding the one whose drawer is open. */
export function pipelineCards(pipeline: PipelineDto): PostDto[] {
  return pipeline.columns.flatMap((column) => column.cards);
}

/** "Showing the newest 24 of 31" when a column holds more posts than it shows. */
export function hiddenCardCount(column: PipelineColumnDto): number {
  return Math.max(0, column.count - column.cards.length);
}
