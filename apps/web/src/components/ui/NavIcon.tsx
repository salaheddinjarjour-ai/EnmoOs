import type { NavIconName } from "@/lib/nav";
import { cx } from "./cx";

/* The small line icons of the primary navigation (top bar and phone drawer), on a 16px grid. */

export function Glyph({
  d,
  className,
  strokeWidth = 1.5,
}: {
  d: string;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className={cx("size-[18px] shrink-0", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

const ICON_PATHS: Record<NavIconName, string> = {
  command: "M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z",
  brief: "M3 4h10v7H7l-3 2.5V11H3z",
  calendar: "M3 4.5h10V13H3zM3 7h10M6 3v3M10 3v3",
  vault: "M3 5.5 8 3l5 2.5v5L8 13l-5-2.5zM3 5.5l5 2.5 5-2.5M8 8v5",
  approvals: "M3 8.5 6.5 12 13 4.5",
  clients:
    "M5.5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM2 13c0-2 1.6-3.5 3.5-3.5S9 11 9 13M11 7.5a1.75 1.75 0 1 0 0-3.5M11.5 9.5c1.4.3 2.5 1.6 2.5 3.5",
  admin: "M8 2.5 13 4.5v3.5c0 3-2.2 5-5 5.5-2.8-.5-5-2.5-5-5.5V4.5z",
  // A light bulb, and a rising line over a baseline.
  brainstorm: "M6 11.5h4M6.5 13.5h3M5 9.5A4 4 0 1 1 11 9.5c-.6.5-1 1.2-1 2H6c0-.8-.4-1.5-1-2z",
  results: "M3 13h10M3.5 10.5 6.5 7.5 9 9.5 12.5 4.5M12.5 4.5H10M12.5 4.5V7",
  // Three agents, wired together.
  team: "M4.5 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM11.5 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM8 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM6 4h4M5.3 5.9 7.1 10M10.7 5.9 8.9 10",
  // Code brackets with a slash.
  developer: "M6 4 2.5 8 6 12M10 4l3.5 4-3.5 4M8.8 3.5 7.2 12.5",
  // A checklist: two ticked lines and one still open.
  tasks: "M2.5 4.5l1.2 1.2 2-2.2M7.5 4.5h6M2.5 9l1.2 1.2 2-2.2M7.5 9h6M3 13h2M7.5 13h6",
};

export function NavIcon({ name, className }: { name: NavIconName; className?: string }) {
  return <Glyph d={ICON_PATHS[name]} strokeWidth={1.4} className={className} />;
}
