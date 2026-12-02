import type { ToolIconName } from "@/lib/context-tools";
import type { NavIconName } from "@/lib/nav";
import { cx } from "./cx";

/* The small line icons of the navigation (the More menu and the right tools rail), on a 16px grid. */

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

const ICON_PATHS: Record<ToolIconName, string> = {
  home: "M2.5 7.5 8 3l5.5 4.5M4 6.5V13h8V6.5M6.5 13V9.5h3V13",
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
  // A star: a mark in the making.
  logo: "M8 2.5l1.6 3.3 3.6.5-2.6 2.5.6 3.6L8 10.7l-3.2 1.7.6-3.6L2.8 6.3l3.6-.5z",
  chat: "M3 4h10v7H7l-3 2.5V11H3z",
  plan: "M5.5 4H13M5.5 8H13M5.5 12H13M2.8 4h.01M2.8 8h.01M2.8 12h.01",
  sources: "M4 2.5h5l3 3v8H4zM9 2.5v3h3M6 8.5h4M6 11h4",
  agents: "M8 2.5 9.5 6.5 13.5 8 9.5 9.5 8 13.5 6.5 9.5 2.5 8 6.5 6.5z",
  activity: "M2 8h2.5l2-4.5 3 9 2-4.5H14",
  assets: "M2.5 3.5h11v9h-11zM2.5 10.5l3-3 2.5 2.5 2-2 3.5 3.5M10 6h.01",
  // A palette.
  design:
    "M8 2.5a5.5 5.5 0 1 0 0 11c.8 0 1.2-.6 1.2-1.2 0-.9-.7-1-.7-1.8 0-.6.5-1 1.1-1H11a2.5 2.5 0 0 0 2.5-2.5c0-2.5-2.5-4.5-5.5-4.5zM5.5 7h.01M7.5 5h.01M10 5.5h.01",
  edit: "M3 13l.8-3.2 7-7 2.4 2.4-7 7zM9.6 4 12 6.4",
  versions: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5v3l2 1.5",
  download: "M8 2.5v8M4.5 7.5 8 11l3.5-3.5M3 13.5h10",
  schedule: "M3 4.5h10V13H3zM3 7h10M6 3v3M10 3v3M8 9v1.5l1 1",
  insights: "M8 2v2M8 12v2M2 8h2M12 8h2M4 4l1.4 1.4M10.6 10.6 12 12M12 4l-1.4 1.4M5.4 10.6 4 12",
  brand: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  access: "M10.5 2.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM8.4 7.6 3 13M5 11l1.5 1.5M6.5 9.5 8 11",
  settings:
    "M3 4.5h6M11.5 4.5H13M3 8h1.5M7 8h6M3 11.5h6M11.5 11.5H13M10.2 3.2v2.6M5.8 6.7v2.6M10.2 10.2v2.6",
  help: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM6.5 6.5a1.5 1.5 0 1 1 2.3 1.3c-.5.3-.8.7-.8 1.2M8 11h.01",
  // Three dots: the phone bar's way to every other place.
  more: "M2.6 8a.9.9 0 1 0 1.8 0 .9.9 0 1 0-1.8 0zM7.1 8a.9.9 0 1 0 1.8 0 .9.9 0 1 0-1.8 0zM11.6 8a.9.9 0 1 0 1.8 0 .9.9 0 1 0-1.8 0z",
  // A checklist: two ticked lines and one still open.
  tasks: "M2.5 4.5l1.2 1.2 2-2.2M7.5 4.5h6M2.5 9l1.2 1.2 2-2.2M7.5 9h6M3 13h2M7.5 13h6",
  // Three stage columns with cards in them.
  projects: "M2.5 3h3v10h-3zM6.5 3h3v7h-3zM10.5 3h3v4h-3z",
};

export function NavIcon({ name, className }: { name: NavIconName; className?: string }) {
  return <Glyph d={ICON_PATHS[name]} strokeWidth={1.4} className={className} />;
}

/** A tool of the right rail: the navigation icons plus the ones only tools use. */
export function ToolIcon({ name, className }: { name: ToolIconName; className?: string }) {
  return <Glyph d={ICON_PATHS[name]} strokeWidth={1.4} className={className} />;
}
