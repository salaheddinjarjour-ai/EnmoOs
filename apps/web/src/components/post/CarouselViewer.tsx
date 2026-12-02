"use client";

import { t } from "@/i18n";
import { useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { clampSlide, slideForKey, slidePosition, swipeStep } from "./carousel";

/*
 * A carousel's slides, one at a time, the way the feed shows them (WAI-ARIA APG carousel): the
 * region is a labelled `carousel` whose slides are labelled "n of N" groups; arrows over the edges,
 * Left/Right (and Home/End) on the focused viewport, a swipe on touch, and dots with the position
 * "n / N" under it. It stops at either end. Slides out of view are inert, so focus and screen
 * readers stay on the one shown. The viewport takes the caller's class and style (its native
 * aspect ratio), so the controls sit outside the frame they describe. It runs left to right in
 * Arabic too, as the slides swipe on the platform.
 */

export interface CarouselSlide {
  key: string;
  content: ReactNode;
}

export function CarouselViewer({
  label,
  slides,
  viewportClassName,
  viewportStyle,
  controls = true,
  className,
  style,
}: {
  /** The carousel's accessible name ("Instagram carousel"). */
  label: string;
  slides: readonly CarouselSlide[];
  /** The viewport fills the carousel's width; give it its aspect ratio here. */
  viewportClassName?: string;
  viewportStyle?: CSSProperties;
  /** Off for thumbnails: only the first slide shows, with no way to move. */
  controls?: boolean;
  className?: string;
  /** The carousel's own box (its width). */
  style?: CSSProperties;
}) {
  const count = slides.length;
  const [requested, setIndex] = useState(0);
  // Slides can be dropped under the viewer (a re-cut with fewer); stay on a real one.
  const index = clampSlide(requested, count);
  const touch = useRef<{ id: number; x: number; y: number } | null>(null);
  const go = (next: number) => setIndex(clampSlide(next, count));
  const atStart = index === 0;
  const atEnd = index >= count - 1;

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!controls) return;
    const next = slideForKey(event.key, index, count);
    if (next === null) return;
    event.preventDefault();
    go(next);
  }

  return (
    <section
      aria-roledescription={t("carousel")}
      aria-label={label}
      dir="ltr"
      style={style}
      className={cx("flex flex-col items-center gap-3", className)}
    >
      <div
        // The viewport takes the keyboard when there is somewhere to go.
        tabIndex={controls && count > 1 ? 0 : undefined}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          if (!controls || event.pointerType === "mouse") return;
          touch.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        }}
        onPointerUp={(event) => {
          const start = touch.current;
          touch.current = null;
          if (!start || start.id !== event.pointerId) return;
          const step = swipeStep(event.clientX - start.x, event.clientY - start.y);
          if (step !== 0) go(index + step);
        }}
        onPointerCancel={() => {
          touch.current = null;
        }}
        style={{ touchAction: "pan-y", ...viewportStyle }}
        className={cx(
          "relative w-full overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper/60",
          viewportClassName,
        )}
      >
        <div
          className="flex size-full transition-transform duration-300 ease-enmo motion-reduce:transition-none"
          style={{ transform: `translateX(-${index * 100}%)` }}
        >
          {slides.map((slide, position) => {
            const shown = position === index;
            return (
              <div
                key={slide.key}
                role="group"
                aria-roledescription={t("slide")}
                aria-label={t("{position} of {count}", { position: position + 1, count })}
                aria-hidden={shown ? undefined : true}
                inert={!shown}
                className="relative size-full shrink-0"
              >
                {slide.content}
              </div>
            );
          })}
        </div>
        {controls && count > 1 ? (
          <>
            <EdgeButton direction="previous" disabled={atStart} onClick={() => go(index - 1)} />
            <EdgeButton direction="next" disabled={atEnd} onClick={() => go(index + 1)} />
          </>
        ) : null}
      </div>
      {controls && count > 1 ? (
        <div className="flex items-center gap-3">
          <ol aria-label={t("Slides")} className="flex items-center">
            {slides.map((slide, position) => (
              <li key={slide.key}>
                <button
                  type="button"
                  onClick={() => go(position)}
                  aria-label={t("Go to slide {position}", { position: position + 1 })}
                  aria-current={position === index ? "true" : undefined}
                  // A phone gets a 36px-tall, 28px-wide target (ten slides still fit); the dot stays small.
                  className="group grid h-9 w-7 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-paper/60 sm:size-5"
                >
                  <span
                    aria-hidden
                    className={cx(
                      "block size-1.5 rounded-full transition duration-250 ease-enmo",
                      position === index
                        ? "scale-125 bg-paper"
                        : "bg-paper/25 group-hover:bg-paper/50",
                    )}
                  />
                </button>
              </li>
            ))}
          </ol>
          <p aria-live="polite" aria-atomic className="tabular-nums text-xs text-steel ">
            {slidePosition(index, count)}
          </p>
        </div>
      ) : null}
    </section>
  );
}

function EdgeButton({
  direction,
  disabled,
  onClick,
}: {
  direction: "previous" | "next";
  disabled: boolean;
  onClick: () => void;
}) {
  const next = direction === "next";
  return (
    <button
      type="button"
      // aria-disabled rather than disabled, so a keyboard user at the end keeps their focus.
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onClick();
      }}
      aria-label={next ? t("Next slide") : t("Previous slide")}
      className={cx(
        "absolute top-1/2 grid size-8 -translate-y-1/2 pointer-coarse:size-11 place-items-center rounded-full border border-paper/15 bg-void/70 text-paper backdrop-blur-sm transition duration-200 ease-enmo",
        "hover:bg-void/90 focus-visible:outline-2 focus-visible:outline-paper/70 aria-disabled:cursor-default aria-disabled:opacity-25",
        next ? "end-2" : "start-2",
      )}
    >
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="size-3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={next ? "m6 3.5 4.5 4.5L6 12.5" : "m10 3.5L5.5 8l4.5 4.5"} />
      </svg>
    </button>
  );
}
