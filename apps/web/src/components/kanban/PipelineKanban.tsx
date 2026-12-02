"use client";

import { rich, richPlural, t } from "@/i18n";
import { PIPELINE_CARDS_PER_COLUMN, type PipelineDto } from "@enmo/shared";
import { KANBAN_COLUMN_LABEL } from "@/i18n/shared";
import { useId, useState } from "react";
import { PostCard } from "@/components/post/PostCard";
import { PostDetailDrawer, type DrawerMode } from "@/components/post/PostDetailDrawer";
import { cx } from "@/components/ui/cx";
import { definePreference } from "@/lib/preference";
import { boardColumns, hiddenCardCount, pipelineCards } from "./pipeline-model";

/*
 * The pipeline board (MASTER_PLAN §03): Idea → Draft → Visual → Approval → Scheduled → Live →
 * Scored, from GET /dashboard/pipeline (a FAILED post stays in the column it failed in). Each
 * column counts every post in it and shows the newest PIPELINE_CARDS_PER_COLUMN. Cards move
 * between columns as events arrive, so the board owns the one detail drawer: a card that moves
 * while its drawer is open must not take the drawer down with it.
 *
 * Folded by default to one line of stage counts (UI revision R7); "Show board" opens it, and the
 * choice is remembered in this browser.
 */

const BOARD = definePreference("enmo:pipeline-board", ["folded", "open"] as const, "folded");

export function PipelineKanban({ pipeline }: { pipeline: PipelineDto }) {
  const [opened, setOpened] = useState<{ postId: string; mode: DrawerMode } | null>(null);
  const [board, setBoard] = BOARD.use();
  const expanded = board === "open";
  const boardId = useId();
  const openPost = opened
    ? pipelineCards(pipeline).find((post) => post.id === opened.postId)
    : undefined;
  const columns = boardColumns(pipeline);

  function toggle() {
    setBoard(expanded ? "folded" : "open");
  }

  return (
    <section aria-label={t("Pipeline")} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="flex items-baseline gap-2.5 font-display text-base font-medium tracking-tight text-paper">
          {rich("Pipeline{total}", {
            total: <span className="tabular-nums text-xs text-steel">{pipeline.total}</span>,
          })}
        </h2>
        {expanded ? null : (
          <ol aria-label={t("Posts per stage")} className="flex flex-wrap items-center gap-1.5">
            {columns.map((column, index) => (
              <li
                key={column.column}
                aria-label={`${KANBAN_COLUMN_LABEL[column.column]}: ${column.count}`}
                className="flex items-center gap-1.5"
              >
                {index > 0 ? (
                  <span aria-hidden className="text-xs text-steel/60">
                    →
                  </span>
                ) : null}
                <span
                  className={cx(
                    "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs",
                    column.count > 0 ? "border-paper/15 text-paper" : "border-line text-steel",
                  )}
                >
                  {KANBAN_COLUMN_LABEL[column.column]}
                  <span className="tabular-nums text-steel">{column.count}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
        <button
          type="button"
          onClick={toggle}
          aria-expanded={expanded}
          aria-controls={boardId}
          className="ms-auto inline-flex h-8 items-center rounded-full pointer-coarse:h-10 border border-line px-3 text-xs font-medium text-steel transition-colors hover:border-paper/25 hover:text-paper"
        >
          {expanded ? t("Hide board") : t("Show board")}
        </button>
      </div>
      <div id={boardId} hidden={!expanded} className="-mx-2 overflow-x-auto px-2 pb-2">
        {expanded ? (
          <ol className="grid min-w-[70rem] grid-cols-7 gap-3">
            {columns.map((column) => {
              const hidden = hiddenCardCount(column);
              return (
                <li key={column.column} className="min-w-0">
                  <section
                    aria-label={t("{column} column", {
                      column: KANBAN_COLUMN_LABEL[column.column],
                    })}
                    className="flex h-full min-h-40 flex-col gap-2 rounded-xl border border-line bg-panel/40 p-2"
                  >
                    <header className="flex items-center justify-between px-1.5 pt-1">
                      <h3 className="text-xs font-medium text-steel">
                        {KANBAN_COLUMN_LABEL[column.column]}
                      </h3>
                      <span className="tabular-nums text-xs text-steel">{column.count}</span>
                    </header>
                    <ul className="flex flex-col gap-2">
                      {column.cards.map((post) => (
                        <li key={post.id}>
                          <PostCard
                            post={post}
                            variant="compact"
                            onOpen={(target, mode) => setOpened({ postId: target.id, mode })}
                          />
                        </li>
                      ))}
                    </ul>
                    {hidden > 0 ? (
                      <p className="mt-auto px-1.5 pb-1 text-xs leading-snug text-steel">
                        {richPlural(
                          hidden,
                          {
                            one: "The newest {PIPELINE_CARDS_PER_COLUMN} of {count}; {count} older post isn't shown.",
                            other:
                              "The newest {PIPELINE_CARDS_PER_COLUMN} of {count}; {count} older posts aren't shown.",
                          },
                          { PIPELINE_CARDS_PER_COLUMN, count: column.count },
                        )}
                      </p>
                    ) : null}
                  </section>
                </li>
              );
            })}
          </ol>
        ) : null}
      </div>
      {openPost ? (
        <PostDetailDrawer
          post={openPost}
          open
          initialMode={opened?.mode}
          onClose={() => setOpened(null)}
          showCampaignLink
        />
      ) : null}
    </section>
  );
}
