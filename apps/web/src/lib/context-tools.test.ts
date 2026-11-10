import { describe, expect, it } from "vitest";
import { clientSwitchHref, contextRail, needsClient, showsClientBar } from "./context-tools";

const labels = (pathname: string, capabilities: readonly never[] | readonly string[] = []) =>
  contextRail({ pathname, clientId: null, capabilities: capabilities as never })?.tools.map(
    (tool) => tool.label,
  );

describe("contextRail", () => {
  it("lists a tab's own screens, named for the rail", () => {
    expect(labels("/home")).toEqual(["Home", "Overview"]);
    expect(labels("/brief")).toEqual(["Chat", "Brainstorm", "Logo ideas"]);
    expect(labels("/lab")).toEqual(["Assets", "Approvals"]);
    expect(labels("/calendar")).toEqual(["Calendar"]);
    expect(labels("/results")).toEqual(["Metrics"]);
    expect(labels("/clients")).toEqual(["Projects"]);
  });

  it("names the rail after its tab", () => {
    const rail = contextRail({ pathname: "/approvals", clientId: null, capabilities: [] });
    expect(rail).toMatchObject({ tab: "lab", heading: "EnmoLab tools" });
  });

  it("shows gated screens only to those who may open them", () => {
    expect(labels("/team")).toEqual(["The Team"]);
    expect(labels("/team", ["integrations.read", "users.manage"])).toEqual([
      "The Team",
      "Developer",
      "Admin",
    ]);
  });

  it("marks the screen the person is on, nested pages and old addresses included", () => {
    const active = (pathname: string) =>
      contextRail({ pathname, clientId: null, capabilities: [] })
        ?.tools.filter((tool) => tool.active)
        .map((tool) => tool.label);
    expect(active("/lab")).toEqual(["Assets"]);
    expect(active("/lab/studio/p1")).toEqual(["Assets"]);
    expect(active("/vault")).toEqual(["Assets"]);
    expect(active("/approvals")).toEqual(["Approvals"]);
    expect(active("/brief/cm1")).toEqual(["Chat"]);
    expect(active("/command")).toEqual(["Overview"]);
  });

  it("carries the current client to the tools that work on one client", () => {
    const rail = contextRail({ pathname: "/lab", clientId: "cl1", capabilities: [] });
    expect(rail?.tools.map((tool) => tool.href)).toEqual([
      "/lab?client=cl1",
      "/approvals?client=cl1",
    ]);
  });

  it("shows what is waiting on a tool", () => {
    const rail = contextRail({
      pathname: "/lab",
      clientId: null,
      capabilities: [],
      counts: { "/approvals": 3 },
    });
    expect(rail?.tools.map((tool) => tool.count)).toEqual([0, 3]);
  });

  it("adds the open page's own tools after the tab's screens", () => {
    const rail = contextRail({
      pathname: "/brief/cm1",
      clientId: null,
      capabilities: [],
      pageTools: [
        { id: "plan", label: "Plan", icon: "plan", href: "/brief/cm1#plan" },
        { id: "agents", label: "Agents", icon: "agents", href: "/brief/cm1#team", active: true },
      ],
    });
    expect(rail?.tools.map((tool) => tool.label)).toEqual([
      "Chat",
      "Brainstorm",
      "Logo ideas",
      "Plan",
      "Agents",
    ]);
    expect(rail?.tools.at(-1)).toMatchObject({ id: "page:agents", active: true, count: 0 });
    // The page's own tool is where the person is: the screen above it is not also "current".
    expect(rail?.tools.filter((tool) => tool.active).map((tool) => tool.label)).toEqual(["Agents"]);
  });

  it("lists a page's tool in the place of the screen it stands in for", () => {
    const tools = (active: string) =>
      contextRail({
        pathname: "/brief/cm1",
        clientId: "cl1",
        capabilities: [],
        pageTools: [
          {
            id: "chat",
            label: "Chat",
            icon: "chat",
            href: "/brief/cm1",
            active: active === "chat",
            replaces: "/brief",
          },
          {
            id: "plan",
            label: "Plan",
            icon: "plan",
            href: "/brief/cm1?view=plan",
            active: active === "plan",
          },
        ],
      })?.tools;
    // One Chat, the campaign's own, where the Brief's "Chat" was; the page's other tools follow.
    expect(tools("chat")?.map((tool) => [tool.label, tool.active])).toEqual([
      ["Chat", true],
      ["Brainstorm", false],
      ["Logo ideas", false],
      ["Plan", false],
    ]);
    expect(tools("chat")?.[0]).toMatchObject({ id: "page:chat", href: "/brief/cm1" });
    expect(tools("chat")?.at(-1)).toMatchObject({ id: "page:plan", href: "/brief/cm1?view=plan" });
    expect(
      tools("plan")
        ?.filter((tool) => tool.active)
        .map((tool) => tool.label),
    ).toEqual(["Plan"]);
  });

  it("adds a tool after the screens when the screen it would stand in for isn't in the tab", () => {
    const rail = contextRail({
      pathname: "/lab",
      clientId: null,
      capabilities: [],
      pageTools: [{ id: "chat", label: "Chat", icon: "chat", href: "/x", replaces: "/brief" }],
    });
    expect(rail?.tools.map((tool) => tool.label)).toEqual(["Assets", "Approvals", "Chat"]);
  });

  it("keeps the screen current while none of the page's tools is", () => {
    const rail = contextRail({
      pathname: "/clients/cl1",
      clientId: "cl1",
      capabilities: [],
      pageTools: [
        { id: "brand", label: "Brand", icon: "brand", href: "/clients/cl1?tab=brand-voice" },
      ],
    });
    expect(rail?.tools.filter((tool) => tool.active).map((tool) => tool.label)).toEqual([
      "Projects",
    ]);
  });

  it("has no rail outside the navigation", () => {
    expect(contextRail({ pathname: "/", clientId: null, capabilities: [] })).toBeNull();
    expect(contextRail({ pathname: "/nowhere", clientId: null, capabilities: [] })).toBeNull();
  });
});

describe("clientSwitchHref", () => {
  it("keeps the screen and swaps the client", () => {
    expect(clientSwitchHref("/calendar", "cl2")).toBe("/calendar?client=cl2");
    expect(clientSwitchHref("/home", "cl2")).toBe("/home?client=cl2");
    expect(clientSwitchHref("/approvals", null)).toBe("/approvals");
  });

  it("leaves a page about one thing of the old client for the screen itself", () => {
    expect(clientSwitchHref("/brief/cm1", "cl2")).toBe("/brief?client=cl2");
    expect(clientSwitchHref("/brief/c/th1", "cl2")).toBe("/brief?client=cl2");
    expect(clientSwitchHref("/lab/studio/p1", "cl2")).toBe("/lab?client=cl2");
    expect(clientSwitchHref("/vault", "cl2")).toBe("/lab?client=cl2");
  });

  it("stays on a client's tool screen, without the old client's campaign", () => {
    const search = new URLSearchParams("client=cl1&campaign=c1");
    expect(clientSwitchHref("/calendar/plan", "cl2", search)).toBe("/calendar/plan?client=cl2");
    expect(clientSwitchHref("/results/insights", "cl2", search)).toBe(
      "/results/insights?client=cl2",
    );
    expect(clientSwitchHref("/results", "cl2", search)).toBe("/results?client=cl2");
    expect(needsClient("/calendar/plan")).toBe(true);
    expect(needsClient("/results/insights")).toBe(true);
    expect(needsClient("/calendar")).toBe(false);
  });

  it("keeps the screen's own filters that still apply, and drops the rest", () => {
    const search = new URLSearchParams("month=2026-12&client=cl1&post=p9");
    expect(clientSwitchHref("/calendar", "cl2", search)).toBe("/calendar?month=2026-12&client=cl2");
    expect(clientSwitchHref("/calendar", null, search)).toBe("/calendar?month=2026-12");
    expect(
      clientSwitchHref("/approvals", "cl2", new URLSearchParams("tab=plans&campaignId=c1")),
    ).toBe("/approvals?tab=plans&client=cl2");
    expect(
      clientSwitchHref("/results", "cl2", new URLSearchParams("from=2026-10-01&to=2026-10-31")),
    ).toBe("/results?from=2026-10-01&to=2026-10-31&client=cl2");
    // EnmoLab's Design view opens the other client's workspace; a take or a search is dropped.
    expect(
      clientSwitchHref("/lab", "cl2", new URLSearchParams("client=cl1&view=design&asset=a1&q=x")),
    ).toBe("/lab?view=design&client=cl2");
    expect(clientSwitchHref("/lab", null, new URLSearchParams("client=cl1&view=design"))).toBe(
      "/lab?view=design",
    );
    // A nested page is about one thing of the old client: nothing of its address is kept.
    expect(clientSwitchHref("/brief/cm1", "cl2", new URLSearchParams("month=2026-12"))).toBe(
      "/brief?client=cl2",
    );
  });

  it("opens the picked client's project from the Clients tab", () => {
    expect(clientSwitchHref("/clients", "cl 2")).toBe("/clients/cl%202");
    expect(clientSwitchHref("/clients/cl1", "cl2")).toBe("/clients/cl2");
    expect(clientSwitchHref("/clients/cl1", null)).toBe("/clients");
  });
});

describe("showsClientBar", () => {
  it("is on for the screens that work on a client and for a client's own pages", () => {
    for (const pathname of [
      "/home",
      "/brief",
      "/brief/cm1",
      "/lab",
      "/approvals",
      "/calendar",
      "/results",
      "/brainstorm",
      "/logo",
      "/clients",
      "/clients/cl1",
    ]) {
      expect(showsClientBar(pathname)).toBe(true);
    }
  });

  it("is off where the work is about the whole workspace", () => {
    for (const pathname of ["/command", "/team", "/developer", "/admin/users", "/"]) {
      expect(showsClientBar(pathname)).toBe(false);
    }
  });
});

describe("needsClient", () => {
  it("is true only where a screen cannot show every client at once", () => {
    expect(needsClient("/results")).toBe(true);
    expect(needsClient("/calendar")).toBe(false);
    expect(needsClient("/home")).toBe(false);
  });
});
