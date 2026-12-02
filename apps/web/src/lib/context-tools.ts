import { t } from "@/i18n";
import type { Capability } from "@enmo/shared";
import { withClient } from "./client-param";
import {
  activeNavItem,
  isNavItemActive,
  MAIN_TABS,
  navHref,
  tabItems,
  type MainTabId,
  type NavIconName,
} from "./nav";

/*
 * The right rail's tools as plain data: the tools that go with the main destination a person is
 * on. A tab's own screens come first (EnmoLab: Assets, Approvals), then whatever the open page
 * adds for the thing it shows (a campaign thread: Plan, Agents, Activity). Every tool is a real
 * place to go: one with nowhere to go is not listed. Pure, so it is unit-tested.
 */

export type ToolIconName =
  | NavIconName
  | "chat"
  | "plan"
  | "sources"
  | "agents"
  | "activity"
  | "assets"
  | "design"
  | "edit"
  | "versions"
  | "download"
  | "schedule"
  | "insights"
  | "brand"
  | "access"
  | "settings"
  | "help"
  | "more";

export interface ContextTool {
  id: string;
  label: string;
  icon: ToolIconName;
  href: string;
  active: boolean;
  /** What is waiting behind it (approvals waiting on the viewer); 0 shows nothing. */
  count: number;
}

/** A tool the open page adds to its tab's rail (lib/page-tools). */
export interface PageTool {
  id: string;
  label: string;
  icon: ToolIconName;
  href: string;
  active?: boolean;
  count?: number;
  /**
   * The screen of the tab this tool stands in for while the page is open (the screen's address,
   * "/brief"): the rail lists the tool in that screen's place instead of both. A campaign's own
   * Chat stands in for the Brief's "Chat", so the rail never shows two tools of one name.
   */
  replaces?: string;
}

export interface ContextRailModel {
  tab: MainTabId;
  /** "EnmoLab tools": the rail's accessible name and its small heading. */
  heading: string;
  tools: ContextTool[];
}

/** What a screen is called in its own tab's rail, where the tab already says the rest. */
const RAIL_LABELS: Readonly<Record<string, string>> = {
  "/brief": t("Chat"),
  "/lab": t("Assets"),
  "/results": t("Metrics"),
  "/clients": t("Clients"),
};

const RAIL_ICONS: Readonly<Record<string, ToolIconName>> = {
  "/brief": "chat",
  "/lab": "assets",
};

export interface ContextRailSource {
  pathname: string;
  clientId: string | null;
  capabilities: readonly Capability[] | undefined;
  counts?: Readonly<Record<string, number>>;
  pageTools?: readonly PageTool[];
}

/** The rail for where the person is, or null on a page outside the navigation. */
export function contextRail({
  pathname,
  clientId,
  capabilities,
  counts,
  pageTools = [],
}: ContextRailSource): ContextRailModel | null {
  const screen = activeNavItem(pathname);
  if (!screen) return null;
  const tab = MAIN_TABS.find((candidate) => candidate.id === screen.tab);
  if (!tab) return null;

  // When the open page marks one of its own tools as current (a client's Brand), that is where
  // the person is; the screen above it (Projects) is then the way back, not a second "current".
  const pageHasCurrent = pageTools.some((tool) => tool.active);
  const ofPage = (tool: PageTool): ContextTool => ({
    id: `page:${tool.id}`,
    label: tool.label,
    icon: tool.icon,
    href: tool.href,
    active: tool.active ?? false,
    count: tool.count ?? 0,
  });
  const items = tabItems(tab.id, capabilities);
  // A page's tool that stands in for one of the tab's screens is listed in that screen's place.
  const standIns = new Map(
    pageTools.flatMap((tool) =>
      tool.replaces && items.some((item) => item.href === tool.replaces)
        ? [[tool.replaces, tool] as const]
        : [],
    ),
  );
  const screens: ContextTool[] = items.map((item) => {
    const standIn = standIns.get(item.href);
    if (standIn) return ofPage(standIn);
    return {
      id: item.href,
      label: RAIL_LABELS[item.href] ?? item.label,
      icon: RAIL_ICONS[item.href] ?? item.icon,
      href: navHref(item, clientId),
      active: isNavItemActive(item, pathname) && !pageHasCurrent,
      count: counts?.[item.href] ?? 0,
    };
  });
  const placed = new Set(standIns.values());
  const fromPage: ContextTool[] = pageTools.filter((tool) => !placed.has(tool)).map(ofPage);

  return {
    tab: tab.id,
    heading: t("{tab} tools", { tab: tab.label }),
    tools: [...screens, ...fromPage],
  };
}

/**
 * Where the client switcher sends the person: the screen they are on, for the client they picked
 * (null: every client). A page about one thing of the old client (a thread, a studio, a filter)
 * cannot follow to another client, so the switch lands on the screen itself.
 */
export function clientSwitchHref(
  pathname: string,
  clientId: string | null,
  search?: { get(name: string): string | null },
): string {
  if (pathname === "/clients" || pathname.startsWith("/clients/")) {
    return clientId ? `/clients/${encodeURIComponent(clientId)}` : "/clients";
  }
  // A tool screen of one client (the publishing plan, what was learned) stays that screen for the
  // next client; its campaign belongs to the old one, so it goes.
  if (CLIENT_TOOL_SCREENS.includes(pathname)) return withClient(pathname, clientId);
  const screen = activeNavItem(pathname);
  if (!screen) return clientId ? `/clients/${encodeURIComponent(clientId)}` : "/clients";
  if (!screen.takesClient) return screen.href;
  // The screen's own filters that still apply to another client (the month, the date range) stay.
  const kept = new URLSearchParams();
  if (search && pathname === screen.href) {
    for (const name of screen.keeps ?? []) {
      const value = search.get(name);
      if (value) kept.set(name, value);
    }
  }
  const query = kept.toString();
  return withClient(query ? `${screen.href}?${query}` : screen.href, clientId);
}

/**
 * Screens that are a tool of their tab rather than one of its own screens, each about one client
 * at a time (milestone 7): the publishing plan under Calendar, what was learned under Results.
 */
export const CLIENT_TOOL_SCREENS: readonly string[] = ["/calendar/plan", "/results/insights"];

/** Whether a page works on exactly one client, so "All clients" is not a choice there. */
export function needsClient(pathname: string): boolean {
  return CLIENT_TOOL_SCREENS.includes(pathname) || activeNavItem(pathname)?.needsClient === true;
}

/** Whether the client bar belongs on a page: one that works on a client, or a client's own. */
export function showsClientBar(pathname: string): boolean {
  if (pathname === "/clients" || pathname.startsWith("/clients/")) return true;
  return activeNavItem(pathname)?.takesClient === true;
}
