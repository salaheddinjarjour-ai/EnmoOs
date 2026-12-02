import { describe, expect, it } from "vitest";
import {
  activeNavItem,
  activeTab,
  formatNavCount,
  isTypingTarget,
  MAIN_TABS,
  NAV_ITEMS,
  navHref,
  navItemForShortcut,
  phoneNav,
  tabCount,
  tabItems,
  tabPrimary,
  visibleNavItems,
} from "./nav";

describe("main tabs", () => {
  it("are the nine destinations, in order", () => {
    expect(MAIN_TABS.map((tab) => tab.label)).toEqual([
      "Home",
      "Brief",
      "EnmoLab",
      "Tasks",
      "Projects",
      "Calendar",
      "Results",
      "Clients",
      "More",
    ]);
  });

  it("each open one screen, except More, which opens its menu", () => {
    expect(MAIN_TABS.map((tab) => tabPrimary(tab.id)?.href)).toEqual([
      "/home",
      "/brief",
      "/lab",
      "/tasks",
      "/projects",
      "/calendar",
      "/results",
      "/clients",
      undefined,
    ]);
  });

  it("every screen belongs to exactly one of them", () => {
    const ids = new Set(MAIN_TABS.map((tab) => tab.id));
    for (const item of NAV_ITEMS) expect(ids.has(item.tab)).toBe(true);
    for (const tab of MAIN_TABS) {
      expect(NAV_ITEMS.filter((item) => item.tab === tab.id && item.primary).length).toBe(
        tab.id === "more" ? 0 : 1,
      );
    }
  });
});

describe("phoneNav", () => {
  const names = (places: ReturnType<typeof phoneNav>["bar"]) => places.map(({ tab }) => tab.label);

  it("puts the first four places in the bar and every other one behind More", () => {
    const nav = phoneNav(["teamTasks.read", "integrations.read", "users.manage"]);
    expect(names(nav.bar)).toEqual(["Home", "Brief", "EnmoLab", "Tasks"]);
    expect(names(nav.places)).toEqual(["Projects", "Calendar", "Results", "Clients"]);
    expect(nav.workspace.map((item) => item.label)).toEqual(["The Team", "Developer", "Admin"]);
  });

  it("leaves nothing out: the bar, More and the tools reach every screen", () => {
    const capabilities = ["teamTasks.read", "integrations.read", "users.manage"] as const;
    const nav = phoneNav(capabilities);
    const tabs = new Set([...nav.bar, ...nav.places].map(({ tab }) => tab.id));
    for (const item of visibleNavItems(capabilities)) {
      expect(tabs.has(item.tab) || nav.workspace.includes(item), item.label).toBe(true);
    }
  });

  it("fills the bar from the next places when the session can't see the team's board", () => {
    expect(names(phoneNav([]).bar)).toEqual(["Home", "Brief", "EnmoLab", "Calendar"]);
    expect(names(phoneNav([]).places)).toEqual(["Results", "Clients"]);
  });
});

describe("tabItems", () => {
  it("lists a tab's screens in rail order", () => {
    expect(tabItems("home", []).map((item) => item.label)).toEqual(["Home", "Overview"]);
    expect(tabItems("brief", []).map((item) => item.label)).toEqual([
      "Brief",
      "Brainstorm",
      "Logo ideas",
    ]);
    expect(tabItems("lab", []).map((item) => item.label)).toEqual(["EnmoLab", "Approvals"]);
  });

  it("hides Developer without integrations.read and Admin without users.manage", () => {
    expect(tabItems("more", ["clients.read"]).map((item) => item.href)).toEqual(["/team"]);
    expect(tabItems("more", ["integrations.read"]).map((item) => item.href)).toEqual([
      "/team",
      "/developer",
    ]);
    expect(
      tabItems("more", ["integrations.read", "users.manage"]).map((item) => item.href),
    ).toEqual(["/team", "/developer", "/admin/users"]);
  });

  it("keeps gated items hidden while capabilities load", () => {
    expect(visibleNavItems(undefined).some((item) => item.requires)).toBe(false);
  });

  it("also lists Admin in the account menu", () => {
    const menu = visibleNavItems(["users.manage"]).filter((item) => item.placement === "menu");
    expect(menu.map((item) => item.label)).toEqual(["Admin"]);
  });
});

describe("activeNavItem", () => {
  it("matches nested routes and extra prefixes", () => {
    expect(activeNavItem("/home")?.label).toBe("Home");
    expect(activeNavItem("/brief/cm123")?.label).toBe("Brief");
    // A quick conversation is a page of the Brief too.
    expect(activeNavItem("/brief/c/th123")?.label).toBe("Brief");
    expect(activeNavItem("/admin/anything")?.label).toBe("Admin");
    expect(activeNavItem("/clients")?.label).toBe("Clients");
    expect(activeNavItem("/team")?.label).toBe("The Team");
    expect(activeNavItem("/developer/anything")?.label).toBe("Developer");
    expect(activeNavItem("/lab")?.label).toBe("EnmoLab");
    expect(activeNavItem("/vault")?.label).toBe("EnmoLab");
  });

  it("treats the old /integrations address as Developer", () => {
    expect(activeNavItem("/integrations")?.href).toBe("/developer");
  });

  it("does not match lookalike prefixes", () => {
    expect(activeNavItem("/briefing")).toBeUndefined();
    expect(activeNavItem("/homework")).toBeUndefined();
    expect(activeNavItem("/")).toBeUndefined();
  });
});

describe("activeTab", () => {
  it("lights the tab a screen belongs to", () => {
    expect(activeTab("/home")).toBe("home");
    expect(activeTab("/command")).toBe("home");
    expect(activeTab("/brief/cm1")).toBe("brief");
    expect(activeTab("/brief/c/th1")).toBe("brief");
    expect(activeTab("/brainstorm")).toBe("brief");
    expect(activeTab("/logo")).toBe("brief");
    expect(activeTab("/lab/studio/p1")).toBe("lab");
    expect(activeTab("/approvals")).toBe("lab");
    expect(activeTab("/vault")).toBe("lab");
    expect(activeTab("/calendar")).toBe("calendar");
    expect(activeTab("/results")).toBe("results");
    expect(activeTab("/clients/cl1")).toBe("clients");
    expect(activeTab("/team")).toBe("more");
    expect(activeTab("/integrations")).toBe("more");
    expect(activeTab("/admin/users")).toBe("more");
    expect(activeTab("/nowhere")).toBeUndefined();
  });
});

describe("tabCount", () => {
  it("adds up what waits behind every screen of a tab", () => {
    expect(tabCount("lab", { "/approvals": 3 })).toBe(3);
    expect(tabCount("lab", { "/approvals": 3, "/lab": 1 })).toBe(4);
    expect(tabCount("brief", { "/approvals": 3 })).toBe(0);
    expect(tabCount("lab", undefined)).toBe(0);
  });
});

describe("navHref", () => {
  const byHref = (href: string) => NAV_ITEMS.find((item) => item.href === href)!;

  it("carries the current client to the screens that work on one client, under one name", () => {
    for (const href of [
      "/home",
      "/brief",
      "/calendar",
      "/approvals",
      "/lab",
      "/brainstorm",
      "/logo",
      "/results",
    ]) {
      expect(navHref(byHref(href), "cl1")).toBe(`${href}?client=cl1`);
    }
  });

  it("leaves screens about everything, and every screen without a client, as they are", () => {
    for (const href of ["/command", "/clients", "/team", "/developer", "/admin/users"]) {
      expect(navHref(byHref(href), "cl1")).toBe(href);
    }
    expect(navHref(byHref("/calendar"), null)).toBe("/calendar");
    expect(navHref(byHref("/calendar"), undefined)).toBe("/calendar");
  });
});

describe("shortcuts", () => {
  it("gives every screen its own letter", () => {
    const keys = NAV_ITEMS.map((item) => item.shortcut);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key).toMatch(/^[a-z]$/);
    expect(keys).not.toContain("g");
  });

  it("resolves a chord key case-insensitively among visible items only", () => {
    const visible = visibleNavItems([]);
    expect(navItemForShortcut("A", visible)?.href).toBe("/approvals");
    expect(navItemForShortcut("h", visible)?.href).toBe("/home");
    expect(navItemForShortcut("u", visible)).toBeUndefined();
    expect(navItemForShortcut("u", visibleNavItems(["users.manage"]))?.href).toBe("/admin/users");
    expect(navItemForShortcut("z", visible)).toBeUndefined();
    expect(navItemForShortcut("d", visible)).toBeUndefined();
    expect(navItemForShortcut("d", visibleNavItems(["integrations.read"]))?.href).toBe(
      "/developer",
    );
  });
});

describe("isTypingTarget", () => {
  it("treats text fields and editable content as typing", () => {
    expect(isTypingTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingTarget({ tagName: "select" })).toBe(true);
    expect(isTypingTarget({ tagName: "INPUT", type: "search" })).toBe(true);
    expect(isTypingTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
  });

  it("lets shortcuts through from buttons, checkboxes and the page", () => {
    expect(isTypingTarget({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget({ tagName: "BODY", isContentEditable: false })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe("formatNavCount", () => {
  it("hides zero and caps large counts", () => {
    expect(formatNavCount(0)).toBeNull();
    expect(formatNavCount(-2)).toBeNull();
    expect(formatNavCount(7)).toBe("7");
    expect(formatNavCount(140)).toBe("99+");
  });
});
