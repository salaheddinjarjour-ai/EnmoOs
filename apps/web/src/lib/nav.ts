import type { Capability } from "@enmo/shared";
import { withClient } from "./client-param";

export type NavIconName =
  | "command"
  | "brief"
  | "calendar"
  | "vault"
  | "approvals"
  | "clients"
  | "admin"
  | "brainstorm"
  | "results"
  | "team"
  | "developer"
  | "tasks";

export type NavSectionId = "workspace" | "library" | "system";

export interface NavItem {
  href: string;
  label: string;
  icon: NavIconName;
  section: NavSectionId;
  /** The second key of the "G then …" chord that jumps here (lowercase). */
  shortcut: string;
  /** Hidden unless the session holds this capability. */
  requires?: Capability;
  /** Also active on these path prefixes (e.g. /admin/* for Admin). */
  matches?: readonly string[];
  /** Where it lives: the top bar's pills by default; "menu" is the account menu only. */
  placement?: "menu";
  /**
   * The screen works on one client at a time, so the navigation carries the current client to it
   * (`?client=`, see lib/client-param.ts) instead of opening it on every client.
   */
  takesClient?: true;
}

export interface NavSection {
  id: NavSectionId;
  label: string;
  items: NavItem[];
}

const SECTION_LABELS: Record<NavSectionId, string> = {
  workspace: "Workspace",
  library: "Library",
  system: "System",
};

/**
 * The six screens plus Admin (MASTER_PLAN §03), grouped by what they are for: the daily loop
 * (brief, schedule, sign off), what the Arsenal has made and who for, and team administration.
 * Order is the sidebar order.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/command",
    label: "Command Center",
    icon: "command",
    section: "workspace",
    shortcut: "h",
  },
  {
    href: "/brief",
    label: "The Brief",
    icon: "brief",
    section: "workspace",
    shortcut: "b",
    takesClient: true,
  },
  {
    href: "/calendar",
    label: "Calendar",
    icon: "calendar",
    section: "workspace",
    shortcut: "l",
    takesClient: true,
  },
  {
    href: "/approvals",
    label: "Approvals",
    icon: "approvals",
    section: "workspace",
    shortcut: "a",
    takesClient: true,
  },
  {
    href: "/tasks",
    label: "Tasks",
    icon: "tasks",
    section: "workspace",
    shortcut: "k",
    requires: "teamTasks.read",
  },
  {
    href: "/lab",
    label: "ENMO Lab",
    icon: "vault",
    section: "workspace",
    shortcut: "v",
    matches: ["/vault"],
    takesClient: true,
  },
  // Phase 2 (docs/PHASE_2_PLAN.md)
  {
    href: "/brainstorm",
    label: "Brainstorm",
    icon: "brainstorm",
    section: "workspace",
    shortcut: "n",
    takesClient: true,
  },
  {
    href: "/results",
    label: "Results",
    icon: "results",
    section: "workspace",
    shortcut: "r",
    takesClient: true,
  },
  { href: "/clients", label: "Clients", icon: "clients", section: "library", shortcut: "c" },
  // Who the agents are, what each one owns and the craft notes it works from (read-only).
  { href: "/team", label: "The Team", icon: "team", section: "library", shortcut: "t" },
  // Everything about the system from an IT and development point of view: its status, the outside
  // services' keys and accounts (Phase 2, unit J), usage and the changelog.
  {
    href: "/developer",
    label: "Developer",
    icon: "developer",
    section: "system",
    shortcut: "d",
    requires: "integrations.read",
    matches: ["/integrations"],
  },
  {
    href: "/admin/users",
    label: "Admin",
    icon: "admin",
    section: "system",
    shortcut: "u",
    requires: "users.manage",
    matches: ["/admin"],
    placement: "menu",
  },
];

/** Where an item opens from the current client: its screen on that client, or the bare screen. */
export function navHref(
  item: Pick<NavItem, "href" | "takesClient">,
  clientId: string | null | undefined,
): string {
  return item.takesClient ? withClient(item.href, clientId) : item.href;
}

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  return [item.href, ...(item.matches ?? [])].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** The screen the pathname belongs to, if it is one of the primary navigation's. */
export function activeNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find((item) => isNavItemActive(item, pathname));
}

/** Items visible to a session; gated items stay hidden until capabilities are known. */
export function visibleNavItems(capabilities: readonly Capability[] | undefined): NavItem[] {
  return NAV_ITEMS.filter(
    (item) => !item.requires || (capabilities?.includes(item.requires) ?? false),
  );
}

/** Visible items grouped into their sections, in order; a section with nothing visible is left out. */
export function navSections(capabilities: readonly Capability[] | undefined): NavSection[] {
  const items = visibleNavItems(capabilities);
  return (Object.keys(SECTION_LABELS) as NavSectionId[])
    .map((id) => ({
      id,
      label: SECTION_LABELS[id],
      items: items.filter((item) => item.section === id),
    }))
    .filter((section) => section.items.length > 0);
}

/*
 * Keyboard navigation: press G, then a screen's letter within NAV_CHORD_TIMEOUT_MS ("G then A"
 * opens Approvals). Never while typing.
 */
export const NAV_CHORD_LEADER = "g";
export const NAV_CHORD_TIMEOUT_MS = 1500;

/** The item a chord's second key opens, among the items the session can see. */
export function navItemForShortcut(key: string, items: readonly NavItem[]): NavItem | undefined {
  const lower = key.toLowerCase();
  return items.find((item) => item.shortcut === lower);
}

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/** Whether a key event's target takes typing, so single-key shortcuts must stay out of its way. */
export function isTypingTarget(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const element = target as { tagName?: unknown; isContentEditable?: unknown; type?: unknown };
  if (element.isContentEditable === true) return true;
  const tag = typeof element.tagName === "string" ? element.tagName.toUpperCase() : "";
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag !== "INPUT") return false;
  const type = typeof element.type === "string" ? element.type.toLowerCase() : "text";
  return !NON_TEXT_INPUT_TYPES.has(type);
}

/** The badge text for a count: nothing at zero, "99+" past 99. */
export function formatNavCount(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 99 ? "99+" : String(Math.floor(count));
}
