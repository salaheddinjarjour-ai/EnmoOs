"use client";

import { t } from "@/i18n";
import { useDraggable } from "@dnd-kit/core";
import type { Platform } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import type { ReactNode } from "react";
import { PLATFORM_DOT } from "@/components/clients/platforms";
import { DryRunTag } from "@/components/post/PublishStatus";
import { cx } from "@/components/ui/cx";
import { UserText } from "@/components/ui/UserText";
import { TakeImage } from "@/components/vault/TakeFrame";
import {
  calendarState,
  chipTitle,
  eventLabel,
  eventStatus,
  eventTime,
  itemTime,
  liveUrlOf,
  STATE_SURFACE,
  type CalendarEntry,
  type CalendarState,
} from "./calendar-model";
import { CalendarStateMark, STATE_WORD } from "./CalendarStateMark";
import { commaList } from "@/lib/comma-list";

/*
 * One item in a day cell: a thumbnail, the time in the client's zone (the viewer's on hover), the
 * client and a status mark, on a bar in the platform's colour. A ghost (a planned post with no job
 * yet) is dashed; a time the Publisher suggested (milestone 7) is dashed in amber and says
 * "Suggested" until a person approves it. Every state draws the surface and mark its legend sample
 * draws (calendarState, STATE_SURFACE, CalendarStateMark), so a Scheduled test run and a Not posted
 * one differ on the chip itself (a clock, a crossed-out circle); those two leave their word out of
 * the chip (their mark, the hover text and the chip's name say it), so the post's title keeps the
 * room, never their mark. Every chip's hover text starts with its state. A LIVE item links to the
 * live post;
 * anything else opens its details, where "Move to date" is the keyboard way to do what a drag does.
 * Only SCHEDULED jobs drag (CalendarEvent), and only with a pointer: a suggestion never does.
 */

/** States whose word a chip leaves out: their mark says it, and the title needs the room. */
const QUIET: ReadonlySet<CalendarState> = new Set(["scheduled", "not-posted"]);

const PLATFORM_TINT: Readonly<Record<Platform, string>> = {
  INSTAGRAM: "bg-ig/25",
  FACEBOOK: "bg-fb/25",
  TIKTOK: "bg-tt/20",
};

export function EventThumb({
  url,
  platform,
  className,
}: {
  url: string | null;
  platform: Platform;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cx(
        "relative block aspect-[9/16] shrink-0 overflow-hidden rounded-[3px] border border-line",
        url ? "bg-void" : PLATFORM_TINT[platform],
        className,
      )}
    >
      {url ? <TakeImage src={url} alt="" /> : null}
    </span>
  );
}

export interface EventChipProps {
  entry: CalendarEntry;
  viewerZone: string;
  onOpen?: () => void;
  /** dnd-kit's node ref, attributes and listeners, when the chip drags. */
  dragRef?: (node: HTMLElement | null) => void;
  dragProps?: Record<string, unknown>;
  /** The chip left behind while its copy follows the pointer. */
  lifted?: boolean;
  /** The copy that follows the pointer (DragOverlay). */
  overlay?: boolean;
  /** Name the client on the chip; off when the month is one client's, where the title shows. */
  showClient?: boolean;
  /**
   * A row with room (the day dialog, the phone agenda): a tap-sized chip that names the platform
   * and the post, so two posts of one client on one day can be told apart without opening them.
   */
  roomy?: boolean;
}

export function EventChip({
  entry,
  viewerZone,
  onOpen,
  dragRef,
  dragProps,
  lifted = false,
  overlay = false,
  showClient = true,
  roomy = false,
}: EventChipProps) {
  const { item, moving } = entry;
  const status = eventStatus(item);
  const state = calendarState(item);
  const at = itemTime(item);
  const time = at !== null && !moving ? eventTime(at, item.timezone, viewerZone) : null;
  const label = eventLabel(item, time?.local ?? null);
  const liveUrl = liveUrlOf(item);
  const draggable = Boolean(dragProps);

  const className = cx(
    "group/event relative flex w-full min-w-0 items-center overflow-hidden rounded-md border text-start transition duration-200 ease-enmo",
    // In a month cell every pixel counts: tight gaps, so the time, state and DRY tag all fit.
    roomy ? "min-h-11 gap-2 py-2 pe-2.5 ps-3" : "gap-1 py-0.5 pe-1 ps-2",
    STATE_SURFACE[state],
    item.kind === "proposal"
      ? "hover:border-amber-400"
      : item.kind === "job" && state !== "failed"
        ? "hover:border-paper/30"
        : null,
    moving && "shimmer",
    draggable && "cursor-grab touch-none active:cursor-grabbing",
    lifted && "opacity-30",
    overlay && "cursor-grabbing border-paper/30 shadow-[0_18px_40px_-16px_rgb(0_0_0/0.9)]",
  );
  const textClass = roomy ? "text-xs" : "text-[11px]";

  const body: ReactNode = (
    <>
      <span
        aria-hidden
        className={cx(
          "absolute inset-y-0 start-0 w-[3px]",
          PLATFORM_DOT[item.platform],
          item.kind === "ghost" && "opacity-70",
        )}
      />
      <span className={cx("flex min-w-0 flex-1 items-center", roomy ? "gap-2" : "gap-1")}>
        {item.kind !== "ghost" ? (
          <span className={cx("leading-none tabular-nums text-paper", textClass)}>
            {time?.local ?? "…"}
          </span>
        ) : null}{" "}
        <span
          className={cx(
            "inline-flex shrink-0 items-center gap-1 leading-none whitespace-nowrap tabular-nums",
            textClass,
            STATE_WORD[state],
          )}
        >
          <CalendarStateMark state={state} />
          {QUIET.has(state) ? null : status.label}
        </span>{" "}
        {roomy ? (
          <span className={cx("shrink-0 leading-none text-paper/85", textClass)}>
            {PLATFORM_LABEL[item.platform]}
          </span>
        ) : null}{" "}
        {/* One name alone sets the direction, so a cut Arabic name loses its end; two names on a
            line are each isolated, so the separator stays between them. */}
        <span
          dir="auto"
          className={cx(
            "min-w-0 flex-1 truncate text-app-start leading-tight text-steel",
            textClass,
          )}
        >
          {roomy && showClient ? (
            <>
              <UserText>{item.clientName}</UserText> · <UserText>{item.title}</UserText>
            </>
          ) : showClient && !roomy ? (
            item.clientName
          ) : (
            item.title
          )}
        </span>{" "}
        {item.kind === "job" && item.dryRun ? <DryRunTag /> : null}
      </span>
    </>
  );

  const title = chipTitle(item, time);
  // What the chip shows, in the order it shows it, ahead of the full description: a name that
  // begins with the visible words is the one a voice user can say (WCAG 2.5.3).
  const shown = [
    item.kind !== "ghost" ? (time?.local ?? "…") : null,
    QUIET.has(state) ? null : status.label,
    roomy ? PLATFORM_LABEL[item.platform] : null,
    roomy
      ? `${showClient ? `${item.clientName} · ` : ""}${item.title}`
      : showClient
        ? item.clientName
        : item.title,
    item.kind === "job" && item.dryRun ? t("Test") : null,
  ]
    .filter(Boolean)
    .join(" ");
  const name = commaList([shown, label]);

  if (liveUrl && !overlay) {
    return (
      <a
        href={liveUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t("{name}, open the live post", { name })}
        title={title}
        data-state={state}
        className={className}
      >
        {body}
      </a>
    );
  }
  return (
    <button
      ref={dragRef}
      type="button"
      {...dragProps}
      aria-label={name}
      title={title}
      data-state={state}
      onClick={onOpen}
      className={className}
    >
      {body}
    </button>
  );
}

/** A chip in the grid: draggable when its job may still move and the viewer may move it. */
export function CalendarEvent({
  entry,
  viewerZone,
  draggable,
  onOpen,
  showClient = true,
}: {
  entry: CalendarEntry;
  viewerZone: string;
  draggable: boolean;
  onOpen: () => void;
  showClient?: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: entry.item.id,
    data: { entry },
    disabled: !draggable,
  });
  return (
    <EventChip
      entry={entry}
      viewerZone={viewerZone}
      onOpen={onOpen}
      dragRef={draggable ? setNodeRef : undefined}
      dragProps={draggable ? { ...attributes, ...listeners } : undefined}
      lifted={isDragging}
      showClient={showClient}
    />
  );
}
