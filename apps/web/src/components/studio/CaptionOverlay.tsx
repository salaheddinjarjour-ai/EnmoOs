"use client";

import { t } from "@/i18n";
import { DESIGN_LIMITS, type CaptionCard } from "@enmo/shared";
import { cx } from "@/components/ui/cx";
import { issueAt, type CutAction } from "./cut-draft";

/*
 * The caption card's words, edited on the canvas: when a card is picked (on the timeline or in
 * the Design panel) its lines sit over the Player where the card lands, lower or in the middle
 * band, each line an input in the caption face. Typing changes the spec's line and carries the
 * words into the scene's on-screen text (cut-draft.ts), so the validator's rule holds.
 */

/** A card's bottom edge from the frame's bottom, as a share of its height (DESIGNED_CARD_BOTTOM / 1920). */
const BOTTOM: Readonly<Record<CaptionCard["placement"], string>> = {
  upper: "71%",
  middle: "44%",
  lower: "27%",
};

export function CaptionOverlay({
  position,
  cardIndex,
  card,
  issues,
  dispatch,
  onClose,
}: {
  position: number;
  cardIndex: number;
  card: CaptionCard;
  issues: ReadonlyMap<string, string>;
  dispatch: (action: CutAction) => void;
  onClose: () => void;
}) {
  const path = `scenes[${position}].cards[${cardIndex}]`;
  return (
    <div
      role="group"
      aria-label={t("Scene {position} card {cardIndex} words", {
        position: position + 1,
        cardIndex: cardIndex + 1,
      })}
      className="absolute inset-x-3 z-20 flex flex-col gap-1.5 rounded-xl border border-enmo/60 bg-void/85 p-2 backdrop-blur-sm"
      style={{ bottom: BOTTOM[card.placement] }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {card.lines.map((line, lineIndex) => {
        const problem = issueAt(issues, `${path}.lines[${lineIndex}].text`);
        return (
          <div key={lineIndex} className="flex items-center gap-1.5">
            <input
              dir="auto"
              aria-label={t("Scene {position} card {cardIndex} line {lineIndex}", {
                position: position + 1,
                cardIndex: cardIndex + 1,
                lineIndex: lineIndex + 1,
              })}
              aria-invalid={problem ? true : undefined}
              title={problem ?? undefined}
              value={line.text}
              onChange={(event) =>
                dispatch({
                  type: "cardLine",
                  position,
                  cardIndex,
                  lineIndex,
                  patch: { text: event.target.value },
                })
              }
              className={cx(
                "min-w-0 flex-1 rounded-md border bg-transparent px-2 py-1 text-center font-tajawal font-black text-paper",
                line.size === "large"
                  ? "text-2xl"
                  : line.size === "medium"
                    ? "text-xl"
                    : "text-base",
                problem ? "border-red-400/70" : "border-transparent focus:border-enmo/60",
              )}
            />
            {card.lines.length > 1 ? (
              <button
                type="button"
                aria-label={t("Remove line {lineIndex}", { lineIndex: lineIndex + 1 })}
                onClick={() => dispatch({ type: "removeLine", position, cardIndex, lineIndex })}
                className="rounded p-1 text-steel hover:text-paper"
              >
                ×
              </button>
            ) : null}
          </div>
        );
      })}
      <div className="flex items-center justify-between gap-2 text-[11px] text-steel">
        <span className="truncate">{issueAt(issues, path) ?? t("Words of the scene")}</span>
        <span className="flex shrink-0 gap-2">
          {card.lines.length < DESIGN_LIMITS.linesPerCardMax ? (
            <button
              type="button"
              onClick={() => dispatch({ type: "addLine", position, cardIndex })}
              className="hover:text-paper"
            >
              {t("+ line")}
            </button>
          ) : null}
          <button type="button" onClick={onClose} className="hover:text-paper">
            {t("Done")}
          </button>
        </span>
      </div>
    </div>
  );
}
