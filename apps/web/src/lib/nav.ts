import { t } from "@/i18n";
import type { Capability } from "@enmo/shared";
import { withClient } from "./client-param";

export type NavIconName =
  | "home"
  | "command"
  | "brief"
  | "calendar"
  | "vault"
  | "approvals"
  | "clients"
  | "admin"
  | "brainstorm"
  | "logo"
  | "results"
  | "team"
  | "developer"
  | "tasks"
  | "projects";

/** The main destinations of the top bar, in order. Every screen belongs to one of them. */
export type MainTabId =
  "home" | "brief" | "lab" | "tasks" | "projects" | "calendar" | "results" | "clients" | "more";

export interface MainTab {
  id: MainTabId;
  label: string;
}

export const MAIN_TABS: readonly MainTab[] = [
  { id: "home", label: t("Home") },
  { id: "brief", label: t("Brief") },
  { id: "lab", label: t("EnmoLab") },
  { id: "tasks", label: t("Tasks") },
  { id: "projects", label: t("Projects") },
  { id: "calendar", label: t("Calendar") },
  { id: "results", label: t("Results") },
  { id: "clients", label: t("Clients") },
  { id: "more", label: t("More") },
];

export interface NavItem {
  href: string;
  label: string;
  icon: NavIconName;
  /** The main destination this screen belongs to: its tab is lit and its tools show in the rail. */
  tab: MainTabId;
  /** The screen its tab opens. One per tab, except More, which opens a menu. */
  primary?: true;
  /** The second key of the "G then …" chord that jumps here (lowercase). */
  shortcut: string;
  /** Hidden unless the session holds this capability. */
  requires?: Capability;
  /** Also active on these path prefixes (e.g. /admin/* for Admin). */
  matches?: readonly string[];
  /** "menu" also lists the screen in the account menu. */
  placement?: "menu";
  /**
   * The screen works on one client at a time, so the navigation carries the current client to it
   * (`?client=`, see lib/client-param.ts) instead of opening it on every client.
   */
  takesClient?: true;
  /** The screen always works on one client: the client bar offers no "All clients" there. */
  needsClient?: true;
  /** Filters of the screen that still mean something for another client; the rest are dropped. */
  keeps?: readonly string[];
}

/**
 * Every screen, grouped under the eight main destinations: Home, Brief, EnmoLab, Tasks,
 * Calendar, Results, Clients and More. A tab's first screen is the one it opens; the others are that tab's
 * tools in the right rail (lib/context-tools). Order is the order of the tabs and of each rail.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/home",
    label: t("Home"),
    icon: "home",
    tab: "home",
    primary: true,
    shortcut: "h",
    takesClient: true,
  },
  { href: "/command", label: t("Overview"), icon: "command", tab: "home", shortcut: "o" },
  {
    href: "/brief",
    label: t("Brief"),
    icon: "brief",
    tab: "brief",
    primary: true,
    shortcut: "b",
    takesClient: true,
  },
  {
    href: "/brainstorm",
    label: t("Brainstorm"),
    icon: "brainstorm",
    tab: "brief",
    shortcut: "n",
    takesClient: true,
    keeps: ["kind"],
  },
  // Works without a client; with one in the client bar it starts from the client's name.
  {
    href: "/logo",
    label: t("Logo ideas"),
    icon: "logo",
    tab: "brief",
    shortcut: "i",
    takesClient: true,
  },
  {
    href: "/lab",
    label: t("EnmoLab"),
    icon: "vault",
    tab: "lab",
    primary: true,
    shortcut: "v",
    matches: ["/vault"],
    takesClient: true,
    // The open section, and the Design view: another client's workspace opens in its place.
    keeps: ["tab", "view"],
  },
  {
    href: "/approvals",
    label: t("Approvals"),
    icon: "approvals",
    tab: "lab",
    shortcut: "a",
    takesClient: true,
    keeps: ["tab", "platform"],
  },
  // The team's own board (who does what, by when). It opens on everyone's tasks, not the client
  // bar's client; a client picked in its own filter is carried on like any other `?client=`.
  {
    href: "/tasks",
    label: t("Tasks"),
    icon: "tasks",
    tab: "tasks",
    primary: true,
    shortcut: "k",
    requires: "teamTasks.read",
  },
  // What ENMO is doing for each client, stage by stage. Team-wide, like the Tasks board.
  {
    href: "/projects",
    label: t("Projects"),
    icon: "projects",
    tab: "projects",
    primary: true,
    shortcut: "p",
    requires: "teamTasks.read",
  },
  {
    href: "/calendar",
    label: t("Calendar"),
    icon: "calendar",
    tab: "calendar",
    primary: true,
    shortcut: "l",
    takesClient: true,
    keeps: ["month"],
  },
  {
    href: "/results",
    label: t("Results"),
    icon: "results",
    tab: "results",
    primary: true,
    shortcut: "r",
    takesClient: true,
    needsClient: true,
    keeps: ["from", "to"],
  },
  {
    href: "/clients",
    label: t("Clients"),
    icon: "clients",
    tab: "clients",
    primary: true,
    shortcut: "c",
    // The first sign-in prompt is the start of a client project.
    matches: ["/welcome"],
  },
  // Who the agents are, what each one owns and the craft notes it works from (read-only).
  { href: "/team", label: t("The Team"), icon: "team", tab: "more", shortcut: "t" },
  // Everything about the system from an IT and development point of view: its status, the outside
  // services' keys and accounts (Phase 2, unit J), usage and the changelog.
  {
    href: "/developer",
    label: t("Developer"),
    icon: "developer",
    tab: "more",
    shortcut: "d",
    requires: "integrations.read",
    matches: ["/integrations"],
  },
  {
    href: "/admin/users",
    label: t("Admin"),
    icon: "admin",
    tab: "more",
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

/** The screen the pathname belongs to, if it is one of the navigation's. */
export function activeNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find((item) => isNavItemActive(item, pathname));
}

/** The main destination a pathname belongs to, if any. */
export function activeTab(pathname: string): MainTabId | undefined {
  return activeNavItem(pathname)?.tab;
}

/** Items visible to a session; gated items stay hidden until capabilities are known. */
export function visibleNavItems(capabilities: readonly Capability[] | undefined): NavItem[] {
  return NAV_ITEMS.filter(
    (item) => !item.requires || (capabilities?.includes(item.requires) ?? false),
  );
}

/** A tab's screens the session can see, in rail order. */
export function tabItems(
  tab: MainTabId,
  capabilities: readonly Capability[] | undefined,
): NavItem[] {
  return visibleNavItems(capabilities).filter((item) => item.tab === tab);
}

/** The screen a tab opens (More has none: it opens a menu of its screens). */
export function tabPrimary(tab: MainTabId): NavItem | undefined {
  return NAV_ITEMS.find((item) => item.tab === tab && item.primary);
}

/** How many destinations the phone's bottom bar shows before More. */
export const PHONE_BAR_TABS = 4;

export interface PhoneNav {
  /** The destinations in the bottom bar, each with the screen it opens. */
  bar: { tab: MainTab; screen: NavItem }[];
  /** The other destinations, listed in the More sheet. */
  places: { tab: MainTab; screen: NavItem }[];
  /** The screens about the workspace itself (The Team, Developer, Admin), under them. */
  workspace: NavItem[];
}

/**
 * The same destinations on a phone: the first four the session can see sit in the bottom bar, the
 * rest behind More. Nothing is left out, and the order is the desktop's.
 */
export function phoneNav(capabilities: readonly Capability[] | undefined): PhoneNav {
  const visible = new Set(visibleNavItems(capabilities).map((item) => item.href));
  const places = MAIN_TABS.flatMap((tab) => {
    const screen = tabPrimary(tab.id);
    return screen && visible.has(screen.href) ? [{ tab, screen }] : [];
  });
  return {
    bar: places.slice(0, PHONE_BAR_TABS),
    places: places.slice(PHONE_BAR_TABS),
    workspace: tabItems("more", capabilities),
  };
}

/** What is waiting behind a tab: the counts of every screen under it, added up. */
export function tabCount(
  tab: MainTabId,
  counts: Readonly<Record<string, number>> | undefined,
): number {
  if (!counts) return 0;
  return NAV_ITEMS.filter((item) => item.tab === tab).reduce(
    (sum, item) => sum + (counts[item.href] ?? 0),
    0,
  );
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
