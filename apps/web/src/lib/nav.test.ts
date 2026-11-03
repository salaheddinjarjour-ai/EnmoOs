import { describe, expect, it } from "vitest";
import {
  activeNavItem,
  formatNavCount,
  isTypingTarget,
  NAV_ITEMS,
  navHref,
  navItemForShortcut,
  navSections,
  visibleNavItems,
} from "./nav";

describe("navSections", () => {
  it("groups the screens in sidebar order and hides Admin without users.manage", () => {
    const sections = navSections(["clients.read"]);
    expect(sections.map((section) => section.id)).toEqual(["workspace", "library"]);
    expect(sections.flatMap((section) => section.items.map((item) => item.label))).toEqual([
      "Home",
      "To approve",
      "My work",
      "Calendar",
      "Clients",
      "Overview",
      "Logo ideas",
      "Results",
      "Brainstorm",
      "The Team",
    ]);
  });

  it("shows the System section to admins", () => {
    const sections = navSections(["users.manage"]);
    expect(sections.at(-1)).toMatchObject({ id: "system", label: "System" });
    expect(sections.at(-1)?.items.map((item) => item.href)).toEqual(["/admin/users"]);
  });

  it("keeps five places in the open, and Developer last under More", () => {
    const sections = navSections(["integrations.read", "users.manage"]);
    expect(sections[0]?.items.map((item) => item.href)).toEqual([
      "/brief",
      "/approvals",
      "/lab",
      "/calendar",
      "/clients",
    ]);
    expect(sections[1]).toMatchObject({ id: "library", label: "More" });
    expect(sections[1]?.items.at(-1)?.href).toBe("/developer");
    expect(sections.at(-1)?.items.map((item) => item.href)).toEqual(["/admin/users"]);
  });

  it("hides Developer without integrations.read", () => {
    expect(
      visibleNavItems(["clients.read", "users.manage"]).map((item) => item.href),
    ).not.toContain("/developer");
  });

  it("makes Developer the last pill and keeps Admin in the account menu", () => {
    const pills = visibleNavItems(["integrations.read", "users.manage"])
      .filter((item) => item.placement !== "menu")
      .map((item) => item.label);
    expect(pills.at(-1)).toBe("Developer");
    expect(pills).not.toContain("Admin");
  });

  it("treats the old /integrations address as Developer", () => {
    expect(activeNavItem("/integrations")?.href).toBe("/developer");
  });

  it("keeps gated items hidden while capabilities load", () => {
    expect(visibleNavItems(undefined).some((item) => item.requires)).toBe(false);
  });
});

describe("activeNavItem", () => {
  it("matches nested routes and extra prefixes", () => {
    expect(activeNavItem("/brief/cm123")?.label).toBe("Home");
    expect(activeNavItem("/admin/anything")?.label).toBe("Admin");
    expect(activeNavItem("/clients")?.label).toBe("Clients");
    expect(activeNavItem("/team")?.label).toBe("The Team");
    expect(activeNavItem("/developer/anything")?.label).toBe("Developer");
    expect(activeNavItem("/lab")?.label).toBe("My work");
    expect(activeNavItem("/vault")?.label).toBe("My work");
  });

  it("does not match lookalike prefixes", () => {
    expect(activeNavItem("/briefing")).toBeUndefined();
    expect(activeNavItem("/")).toBeUndefined();
  });
});

describe("navHref", () => {
  const byHref = (href: string) => NAV_ITEMS.find((item) => item.href === href)!;

  it("carries the current client to the screens that work on one client, under one name", () => {
    for (const href of ["/brief", "/calendar", "/approvals", "/lab", "/brainstorm", "/results"]) {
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
