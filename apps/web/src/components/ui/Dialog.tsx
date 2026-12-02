"use client";

import { t } from "@/i18n";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { cx } from "./cx";
import { useSheetDrag } from "./use-sheet-drag";

/*
 * Modal built on the native <dialog> + showModal(): the browser supplies the focus trap, inert
 * background, Escape handling and the `dialog` role. Content mounts only while open, so every
 * opening starts from fresh form state. On a phone it is a sheet that rises from the bottom edge,
 * the whole width of the window, with its actions pinned under the thumb (DialogActions); pulling
 * it down by its header closes it (use-sheet-drag).
 */

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  size?: "sm" | "md" | "lg";
  /** Block Escape / backdrop dismissal while something is saving. */
  dismissible?: boolean;
}

const WIDTHS = { sm: "sm:max-w-md", md: "sm:max-w-xl", lg: "sm:max-w-3xl" } as const;

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  size = "md",
  dismissible = true,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const drag = useSheetDrag({ enabled: dismissible, onDismiss: onClose });

  // A layout effect, so the dialog is open before any child's effect runs. A child that focuses
  // its own field on mount (the command palette's search box) would otherwise call focus() on an
  // element inside a still-closed <dialog>, which does nothing, and showModal() would then hand
  // the focus to the Close button.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // With nothing to type, the browser hands the focus to the Close button. Opened by a finger,
      // that draws a ring round it for no reason: the title takes the focus instead.
      if (document.activeElement === closeRef.current && matchMedia("(pointer: coarse)").matches) {
        titleRef.current?.focus();
      }
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        if (dismissible) onClose();
      }}
      onClick={(event) => {
        // Only the backdrop reports the <dialog> itself as the target: the panel fills the box.
        if (event.target === event.currentTarget && dismissible) onClose();
      }}
      className={cx(
        // Its own alignment: one opened from a right-aligned table cell would inherit that.
        "m-auto max-h-[calc(100dvh-4rem)] w-[calc(100%-2rem)] overflow-visible bg-transparent p-0 text-start text-paper",
        // A phone: the sheet, against the bottom edge and as wide as the window.
        "max-sm:mx-0 max-sm:mt-auto max-sm:mb-0 max-sm:max-h-[calc(100dvh-var(--safe-top)-1.5rem)] max-sm:w-full max-sm:max-w-none",
        "backdrop:bg-void/75 backdrop:backdrop-blur-sm max-sm:backdrop:bg-black/45 max-sm:backdrop:backdrop-blur-none",
        "translate-y-0 opacity-100 transition-[opacity,translate] duration-250 ease-enmo starting:translate-y-2 starting:opacity-0",
        "max-sm:duration-300 max-sm:starting:translate-y-full max-sm:starting:opacity-100",
        WIDTHS[size],
      )}
    >
      {open ? (
        <div className="flex max-h-[calc(100dvh-4rem)] flex-col overflow-hidden rounded-2xl border border-line-strong bg-panel shadow-[0_32px_100px_-40px_rgb(7_10_8/0.7)] max-sm:max-h-[calc(100dvh-var(--safe-top)-1.5rem)] max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0">
          <header
            {...drag}
            className="relative flex flex-none items-start justify-between gap-4 border-b border-line px-6 pt-5 pb-4 max-sm:touch-none max-sm:px-4 max-sm:pt-6 max-sm:pb-3"
          >
            {/* The handle a sheet is pulled by; the Close button does the same for everyone else. */}
            <span
              aria-hidden
              className="absolute top-2 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-paper/20 sm:hidden"
            />
            <div className="flex min-w-0 flex-col gap-1">
              <h2
                ref={titleRef}
                id={titleId}
                tabIndex={-1}
                className="font-display text-lg font-semibold tracking-tight outline-none"
              >
                {title}
              </h2>
              {description ? (
                <p id={descriptionId} className="text-sm leading-relaxed text-steel">
                  {description}
                </p>
              ) : null}
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              disabled={!dismissible}
              aria-label={t("Close")}
              className="-mt-1.5 -me-3 flex size-9 flex-none pointer-coarse:-mt-2.5 pointer-coarse:size-11 items-center justify-center rounded-lg text-steel transition duration-200 hover:bg-raised hover:text-paper disabled:opacity-40"
            >
              <svg
                aria-hidden
                viewBox="0 0 16 16"
                className="size-4"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeLinecap="round"
              >
                <path d="m4 4 8 8M12 4l-8 8" />
              </svg>
            </button>
          </header>
          {/* The padding is inside the scroller: a row pinned to the bottom (DialogActions) sits on
              the sheet's edge, not above a strip of the form. */}
          <div className="overflow-y-auto overscroll-contain">
            <div className="px-6 py-5 max-sm:px-4 max-sm:pt-4 max-sm:pb-[calc(1rem+var(--safe-bottom))]">
              {children}
            </div>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

/**
 * The action row at the bottom of a dialog form: right-aligned, and on a phone full-width buttons
 * pinned to the bottom of the sheet, so a long form never hides its Save under the fold.
 */
export function DialogActions({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cx(
        "mt-2 flex items-center justify-end gap-2 border-t border-line pt-5",
        "max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:-mx-4 max-sm:-mb-[calc(1rem+var(--safe-bottom))] max-sm:flex-wrap max-sm:bg-panel max-sm:px-4 max-sm:pt-3 max-sm:pb-[max(0.75rem,var(--safe-bottom))] max-sm:[&>a]:flex-1 max-sm:[&>button]:flex-1",
        className,
      )}
    >
      {children}
    </div>
  );
}
