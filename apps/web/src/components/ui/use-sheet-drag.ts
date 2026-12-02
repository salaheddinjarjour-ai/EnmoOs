"use client";

import { useRef, type PointerEvent } from "react";

/*
 * Pulling a bottom sheet down by its header closes it, the way sheets close on a phone. The sheet
 * follows the finger; let go past a third of its height, or with a flick, and it leaves from where
 * it is; let go sooner and it settles back. Touch only, and only where dialogs are sheets
 * (below Tailwind's `sm`, ui/Dialog): a mouse has the Close button and the backdrop.
 */

const SHEET_QUERY = "(width < 40rem)";
/** Pixels per millisecond that count as a flick. */
const FLICK = 0.5;
const LEAVE_MS = 200;

/** The handlers sit on the sheet's header; the sheet itself is the <dialog> around it. */
const sheetOf = (event: PointerEvent<HTMLElement>) => event.currentTarget.closest("dialog");

function settle(sheet: HTMLElement | null) {
  if (!sheet) return;
  sheet.style.transition = "";
  sheet.style.translate = "";
}

export function useSheetDrag({ enabled, onDismiss }: { enabled: boolean; onDismiss: () => void }) {
  const drag = useRef<{ id: number; from: number; last: number; at: number; speed: number } | null>(
    null,
  );

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (!enabled || event.pointerType !== "touch" || !event.isPrimary) return;
      if (!window.matchMedia(SHEET_QUERY).matches) return;
      if ((event.target as Element).closest("button, a, input")) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = {
        id: event.pointerId,
        from: event.clientY,
        last: event.clientY,
        at: event.timeStamp,
        speed: 0,
      };
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const state = drag.current;
      const sheet = sheetOf(event);
      if (!state || state.id !== event.pointerId || !sheet) return;
      state.speed = (event.clientY - state.last) / Math.max(1, event.timeStamp - state.at);
      state.last = event.clientY;
      state.at = event.timeStamp;
      const down = event.clientY - state.from;
      // Upwards it resists: the sheet is already as tall as it gets.
      sheet.style.transition = "none";
      sheet.style.translate = `0 ${down > 0 ? down : down / 8}px`;
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const state = drag.current;
      const sheet = sheetOf(event);
      if (!state || state.id !== event.pointerId || !sheet) return;
      drag.current = null;
      const down = event.clientY - state.from;
      if (down <= 0 || (down < sheet.offsetHeight / 3 && state.speed < FLICK)) {
        settle(sheet);
        return;
      }
      sheet.style.transition = `translate ${LEAVE_MS}ms ease-out`;
      sheet.style.translate = "0 100%";
      window.setTimeout(() => {
        onDismiss();
        // After the sheet has closed, so it doesn't jump back for a frame.
        requestAnimationFrame(() => settle(sheet));
      }, LEAVE_MS);
    },
    onPointerCancel(event: PointerEvent<HTMLElement>) {
      drag.current = null;
      settle(sheetOf(event));
    },
  };
}
