import {
  KANBAN_COLUMN_LABEL,
  KanbanColumn,
  PIPELINE_CARDS_PER_COLUMN,
  type PipelineDto,
  type PostDto,
  type PostUpdatedPayload,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { boardColumns, hiddenCardCount, patchPipeline, pipelineCards } from "./pipeline-model";

const AT = "2027-03-01T10:00:00.000Z";

function post(id: string, overrides: Partial<PostDto> = {}): PostDto {
  return {
    id,
    campaignId: "c1",
    clientId: "cl1",
    ref: id,
    type: "REEL",
    platforms: ["INSTAGRAM"],
    status: "PENDING_APPROVAL",
    column: "APPROVAL",
    pill: "PENDING_APPROVAL",
    approved: false,
    failed: false,
    targetDate: "2027-03-01",
    pillar: null,
    angle: null,
    hook: null,
    copy: null,
    currentAssets: [],
    placeholderVisuals: false,
    humanEditCount: 0,
    editable: false,
    revision: 0,
    needsAttention: false,
    attentionReason: null,
    qaNotes: null,
    approvedAt: null,
    liveAt: null,
    publishing: [],
    variants: [],
    currentApproval: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

function board(cards: Partial<Record<KanbanColumn, PostDto[]>>, counts = {}): PipelineDto {
  const extra = counts as Partial<Record<KanbanColumn, number>>;
  const columns = KanbanColumn.options.map((column) => ({
    column,
    label: KANBAN_COLUMN_LABEL[column],
    count: (cards[column]?.length ?? 0) + (extra[column] ?? 0),
    cards: cards[column] ?? [],
  }));
  const all = columns.flatMap((column) => column.cards);
  return {
    columns,
    total: columns.reduce((sum, column) => sum + column.count, 0),
    needsAttention: all.filter((card) => card.needsAttention || card.failed).length,
  };
}

function update(postId: string, overrides: Partial<PostUpdatedPayload> = {}): PostUpdatedPayload {
  return {
    postId,
    campaignId: "c1",
    clientId: "cl1",
    status: "SCHEDULED",
    column: "SCHEDULED",
    pill: "SCHEDULED",
    needsAttention: false,
    ...overrides,
  };
}

const column = (pipeline: PipelineDto, name: KanbanColumn) =>
  pipeline.columns.find((entry) => entry.column === name)!;

describe("patchPipeline", () => {
  it("moves an approved card to the front of Scheduled, and both counts follow", () => {
    const before = board({
      APPROVAL: [post("p1"), post("p2")],
      SCHEDULED: [post("p9", { status: "SCHEDULED", column: "SCHEDULED", pill: "SCHEDULED" })],
    });
    const after = patchPipeline(before, update("p2"));

    expect(column(after, "APPROVAL").cards.map((card) => card.id)).toEqual(["p1"]);
    expect(column(after, "APPROVAL").count).toBe(1);
    expect(column(after, "SCHEDULED").cards.map((card) => card.id)).toEqual(["p2", "p9"]);
    expect(column(after, "SCHEDULED").count).toBe(2);
    expect(column(after, "SCHEDULED").cards[0]).toMatchObject({
      status: "SCHEDULED",
      pill: "SCHEDULED",
      approved: true,
    });
    expect(after.total).toBe(before.total);
  });

  it("keeps a column at its card cap while its count grows", () => {
    const scheduled = Array.from({ length: PIPELINE_CARDS_PER_COLUMN }, (_, index) =>
      post(`s${index}`, { status: "SCHEDULED", column: "SCHEDULED", pill: "SCHEDULED" }),
    );
    const before = board({ APPROVAL: [post("p1")], SCHEDULED: scheduled }, { SCHEDULED: 5 });
    const after = patchPipeline(before, update("p1"));
    const target = column(after, "SCHEDULED");
    expect(target.cards).toHaveLength(PIPELINE_CARDS_PER_COLUMN);
    expect(target.cards[0]!.id).toBe("p1");
    expect(target.count).toBe(PIPELINE_CARDS_PER_COLUMN + 6);
    expect(hiddenCardCount(target)).toBe(6);
  });

  it("patches a card in place when its column doesn't change, and tracks the attention count", () => {
    const before = board({ APPROVAL: [post("p1"), post("p2")] });
    const after = patchPipeline(
      before,
      update("p1", { status: "PENDING_APPROVAL", column: "APPROVAL", needsAttention: true }),
    );
    expect(column(after, "APPROVAL").cards.map((card) => card.id)).toEqual(["p1", "p2"]);
    expect(column(after, "APPROVAL").cards[0]!.needsAttention).toBe(true);
    expect(after.needsAttention).toBe(1);

    const cleared = patchPipeline(
      after,
      update("p1", { status: "PENDING_APPROVAL", column: "APPROVAL" }),
    );
    expect(cleared.needsAttention).toBe(0);
  });

  it("leaves the board alone for a post it has no card for (the refetch places it)", () => {
    const before = board({ APPROVAL: [post("p1")] });
    expect(patchPipeline(before, update("elsewhere"))).toBe(before);
  });
});

describe("boardColumns", () => {
  it("lists the seven columns in board order, filling any the response left out", () => {
    const pipeline = board({ LIVE: [post("p1", { column: "LIVE" })] });
    const shuffled: PipelineDto = {
      ...pipeline,
      columns: [...pipeline.columns].reverse().filter((entry) => entry.column !== "IDEA"),
    };
    const columns = boardColumns(shuffled);
    expect(columns.map((entry) => entry.column)).toEqual(KanbanColumn.options);
    expect(columns[0]).toEqual({ column: "IDEA", label: "Idea", count: 0, cards: [] });
    expect(pipelineCards(shuffled).map((card) => card.id)).toEqual(["p1"]);
  });
});
