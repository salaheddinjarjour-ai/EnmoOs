import type { ClientDto, DesignSessionResponse } from "@enmo/shared";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { API_URL, DESIGN_DAEMON_PORT, DESIGN_GATEWAY_ORIGIN, E2E_ADMIN, WEB_URL } from "./env";
import { designProjectIdFor, FakeDesignDaemon, fakeWorkspaceHeading } from "./fake-design";
import { primaryNav, signIn } from "./helpers";

/*
 * EnmoLab's Design view (full experience plan, milestone 5): the client's own OpenDesign project in
 * a frame inside the Lab, under ENMO's sign-in. The API and its gateway are the real ones; the
 * OpenDesign daemon behind them is a fake (e2e/fake-design.ts) whose one page says it is a fake.
 *
 * The rail's Design tool opens the client's project, which the API makes and writes the brand
 * into; the frame opens a one-time link. Reload asks for a new link and the old one is spent;
 * leaving and coming back asks again; the client bar switches the frame to the other client's
 * project. A client in setup, no client, and a server without the workspace each say so instead
 * of showing a frame. A workspace that stopped answering is said in ENMO's words (opening writes
 * the brand in first, so ENMO finds out before any frame opens), and "Try again" recovers once it
 * is back. On a phone the frame fills the width under the header and the page never scrolls
 * sideways.
 */

test.describe.configure({ mode: "serial" });

const CLIENT = "Design Cafe";
const OTHER = "Design Bakery";
const IN_SETUP = "Design Setup Co";
const PHONE = { width: 390, height: 844 } as const;
/** What milestone 0 proved the frame needs (apps/api/src/scripts/design-proof.ts). */
const SANDBOX =
  "allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-modals";
const NOT_ANSWERING = "The design workspace is not answering. Try again in a moment.";

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const shared: { state?: StorageState; clientId?: string; otherId?: string; setupId?: string } = {};
const daemon = new FakeDesignDaemon(DESIGN_DAEMON_PORT);

test.beforeAll(async () => {
  await daemon.start();
});

test.afterAll(async ({ browser }) => {
  await daemon.stop();
  // Leave the roster as the later specs expect it: these clients are this spec's own.
  if (!shared.state) return;
  const context = await browser.newContext({ storageState: shared.state });
  try {
    for (const id of [shared.clientId, shared.otherId, shared.setupId]) {
      if (!id) continue;
      await context.request.post(`${API_URL}/v1/clients/${id}/archive`, {
        headers: { origin: WEB_URL },
      });
    }
  } finally {
    await context.close();
  }
});

async function open(browser: Browser, viewport?: { width: number; height: number }) {
  if (!shared.state || !shared.clientId || !shared.otherId) {
    throw new Error("The first test didn't leave a signed-in session and two clients");
  }
  const context = await browser.newContext({
    storageState: shared.state,
    ...(viewport ? { viewport } : {}),
  });
  return { context, page: await context.newPage() };
}

async function createClient(page: Page, data: Record<string, unknown>): Promise<string> {
  const created = await page.request.post(`${API_URL}/v1/clients`, {
    data,
    headers: { origin: WEB_URL },
  });
  expect(created.ok(), await created.text()).toBe(true);
  return ((await created.json()) as ClientDto).id;
}

interface Opening {
  clientId: string;
  status: number;
  body: DesignSessionResponse | null;
}

/** Every way in the page asks the API for, in the order it asked. */
function watchOpenings(page: Page): Opening[] {
  const openings: Opening[] = [];
  page.on("response", (response) => {
    if (response.request().method() !== "POST") return;
    const match = /^\/v1\/clients\/([^/]+)\/design\/session$/.exec(
      new URL(response.url()).pathname,
    );
    if (!match) return;
    const entry: Opening = {
      clientId: decodeURIComponent(match[1]!),
      status: response.status(),
      body: null,
    };
    openings.push(entry);
    if (response.ok()) {
      void response.json().then(
        (body) => {
          entry.body = body as DesignSessionResponse;
        },
        () => undefined,
      );
    }
  });
  return openings;
}

const summary = (openings: readonly Opening[]) =>
  openings.map((opening) => `${opening.clientId} ${opening.status}`);

/** The answer to one opening, once it has been read. */
async function answerOf(openings: readonly Opening[], index: number) {
  await expect.poll(() => openings[index]?.body ?? null).not.toBeNull();
  return openings[index]!.body!;
}

function region(page: Page): Locator {
  return page.getByRole("region", { name: /^Design workspace/ });
}

function rail(page: Page): Locator {
  return page.getByRole("navigation", { name: "EnmoLab tools" });
}

/** The fake workspace's heading inside the frame, for a client's project. */
function workspaceHeading(page: Page, clientName: string, clientId: string): Locator {
  return page
    .frameLocator(`iframe[title="Design workspace for ${clientName}"]`)
    .getByRole("heading", { name: fakeWorkspaceHeading(designProjectIdFor(clientId)) });
}

async function sideways(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

test("the Design view opens the client's own project inside EnmoLab, from the rail", async ({
  page,
}) => {
  await signIn(page, E2E_ADMIN);
  shared.clientId = await createClient(page, {
    name: CLIENT,
    brandVoice: "Warm, plain and short.",
  });
  shared.otherId = await createClient(page, { name: OTHER });
  shared.state = await page.context().storageState();
  const id = shared.clientId;
  const openings = watchOpenings(page);

  // The Lab's header and its empty deliverables lead there, as does the rail.
  await page.goto(`/lab?client=${id}`);
  await expect(page.getByRole("heading", { level: 1, name: "EnmoLab" })).toBeVisible();
  const designPath = `/lab?client=${id}&view=design`;
  await expect(page.getByRole("link", { name: "Design workspace", exact: true })).toHaveAttribute(
    "href",
    designPath,
  );
  await expect(
    page.getByRole("link", { name: "Or make something yourself in the design workspace" }),
  ).toHaveAttribute("href", designPath);
  const tool = rail(page).getByRole("link", { name: "Design", exact: true });
  await expect(tool).toHaveAttribute("href", designPath);
  await expect(tool).not.toHaveAttribute("aria-current", "page");
  expect(summary(openings)).toEqual([]);

  await tool.click();
  await expect(page).toHaveURL(new RegExp(`/lab\\?client=${id}&view=design$`));
  await expect(tool).toHaveAttribute("aria-current", "page");
  await expect(rail(page).getByRole("link", { name: "Assets", exact: true })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(
    primaryNav(page).getByRole("link", { name: "EnmoLab", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Design workspace · ${CLIENT}`);
  await expect(region(page)).toContainText(
    "OpenDesign, opened inside ENMO. Your ENMO sign-in opens this client's project only.",
  );
  await expect(region(page)).toContainText(
    "Nothing made here is published until it comes back through ENMO's approval.",
  );

  // The client's project, through the gateway, inside the frame.
  await expect(workspaceHeading(page, CLIENT, id)).toBeVisible();
  const frame = page.locator("iframe");
  await expect(frame).toHaveCount(1);
  await expect(frame).toHaveAttribute("sandbox", SANDBOX);
  await expect(frame).toHaveAttribute("allow", "clipboard-write; fullscreen");

  // One way in was asked for, and the link is the frame's alone: not in the address, not stored.
  await expect.poll(() => summary(openings)).toEqual([`${id} 201`]);
  const answer = await answerOf(openings, 0);
  expect(answer.workspace.projectId).toBe(designProjectIdFor(id));
  expect(answer.enterUrl.startsWith(`${DESIGN_GATEWAY_ORIGIN}/__enmo/enter?t=`)).toBe(true);
  await expect(frame).toHaveAttribute("src", answer.enterUrl);
  const token = new URL(answer.enterUrl).searchParams.get("t") ?? "";
  expect(token.length).toBeGreaterThan(30);
  expect(page.url()).not.toContain(token);
  const stored = await page.evaluate(() =>
    JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]),
  );
  expect(stored).not.toContain(token);

  // What the workspace was given: this client's project, and its brand written in.
  const projectId = designProjectIdFor(id);
  const made = daemon.calls
    .filter((call) => call.method === "POST" && call.url === "/api/projects")
    .map((call) => JSON.parse(call.body) as { id: string; name: string });
  expect(made).toEqual([expect.objectContaining({ id: projectId, name: CLIENT })]);
  const brand = daemon.files.get(`${projectId}/ENMO-BRAND.md`) ?? "";
  expect(brand).toContain(`# ${CLIENT}: brand, from ENMO`);
  expect(brand).toContain("Warm, plain and short.");

  // The frame fills the rest of the window, and the page itself does not scroll.
  const box = await frame.boundingBox();
  const height = page.viewportSize()!.height;
  expect(box).not.toBeNull();
  expect(box!.y + box!.height).toBeLessThanOrEqual(height);
  expect(box!.y + box!.height).toBeGreaterThan(height - 60);
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
  ).toBeLessThanOrEqual(2);
});

test("Reload asks for a new way in, the link used before is spent, and coming back asks again", async ({
  browser,
}) => {
  const { context, page } = await open(browser);
  try {
    const id = shared.clientId!;
    const openings = watchOpenings(page);
    await page.goto(`/lab?client=${id}&view=design`);
    await expect(workspaceHeading(page, CLIENT, id)).toBeVisible();
    await expect.poll(() => summary(openings)).toEqual([`${id} 201`]);
    const first = await answerOf(openings, 0);

    await region(page).getByRole("button", { name: "Reload", exact: true }).click();
    await expect.poll(() => summary(openings)).toEqual([`${id} 201`, `${id} 201`]);
    const second = await answerOf(openings, 1);
    expect(second.enterUrl).not.toBe(first.enterUrl);
    await expect(workspaceHeading(page, CLIENT, id)).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(1);
    await expect(page.locator("iframe")).toHaveAttribute("src", second.enterUrl);

    // Both links were used by the frame: neither opens anything a second time.
    for (const used of [first, second]) {
      const again = await page.request.get(used.enterUrl, { maxRedirects: 0 });
      expect(again.status(), used.enterUrl).toBe(401);
    }

    // Close leaves the view and drops the frame; the Lab's own tool is current again.
    await region(page).getByRole("button", { name: "Close", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/lab\\?client=${id}$`));
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: "EnmoLab" })).toBeVisible();
    await expect(rail(page).getByRole("link", { name: "Assets", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );

    // Opening it again is a new way in, never the old one.
    await rail(page).getByRole("link", { name: "Design", exact: true }).click();
    await expect(workspaceHeading(page, CLIENT, id)).toBeVisible();
    await expect.poll(() => summary(openings)).toHaveLength(3);
    const third = await answerOf(openings, 2);
    expect([first.enterUrl, second.enterUrl]).not.toContain(third.enterUrl);
    await expect(page.locator("iframe")).toHaveAttribute("src", third.enterUrl);
  } finally {
    await context.close();
  }
});

test("the client bar switches the frame to the other client's project", async ({ browser }) => {
  const { context, page } = await open(browser);
  try {
    const id = shared.clientId!;
    const otherId = shared.otherId!;
    const openings = watchOpenings(page);
    await page.goto(`/lab?client=${id}&view=design`);
    await expect(workspaceHeading(page, CLIENT, id)).toBeVisible();

    await page.getByLabel("Client", { exact: true }).selectOption({ label: OTHER });
    await expect(page).toHaveURL(
      new RegExp(`/lab\\?(?=.*client=${otherId}(&|$))(?=.*view=design(&|$))`),
    );
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Design workspace · ${OTHER}`);
    await expect(workspaceHeading(page, OTHER, otherId)).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(1);
    await expect.poll(() => summary(openings)).toEqual([`${id} 201`, `${otherId} 201`]);
    const other = await answerOf(openings, 1);
    expect(other.workspace.projectId).toBe(designProjectIdFor(otherId));
    await expect(page.locator("iframe")).toHaveAttribute("src", other.enterUrl);
    expect(daemon.files.get(`${designProjectIdFor(otherId)}/ENMO-BRAND.md`)).toContain(
      `# ${OTHER}: brand, from ENMO`,
    );

    // The Lab itself follows the client bar too: Close lands on the other client's work.
    await region(page).getByRole("button", { name: "Close", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/lab\\?client=${otherId}$`));
    await expect(page.getByText(`${OTHER} · 0 campaigns · 0 deliverables`)).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("a client in setup, no client, and a server without the workspace each say so, with no frame", async ({
  browser,
}) => {
  const { context, page } = await open(browser);
  try {
    const id = shared.clientId!;
    shared.setupId = await createClient(page, { name: IN_SETUP, guidedSetup: true });
    const setupId = shared.setupId;
    const openings = watchOpenings(page);

    // In setup: where to finish it, and no way in is asked for.
    await page.goto(`/lab?client=${setupId}&view=design`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      `Design workspace · ${IN_SETUP}`,
    );
    await expect(
      region(page)
        .getByRole("status")
        .filter({ hasText: `${IN_SETUP} is still being set up.` }),
    ).toBeVisible();
    await expect(region(page).getByRole("link", { name: "Continue setup" })).toHaveAttribute(
      "href",
      `/clients/${setupId}/setup`,
    );
    await expect(region(page).getByRole("button", { name: "Reload" })).toHaveCount(0);
    await expect(page.locator("iframe")).toHaveCount(0);

    // No client: whose workspace? Each client is a link to its own.
    await page.goto("/lab?view=design");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Design workspace");
    const choose = page.getByRole("region", { name: "Choose a client" });
    await expect(choose).toBeVisible();
    await expect(choose.getByRole("link", { name: OTHER, exact: true })).toHaveAttribute(
      "href",
      `/lab?client=${shared.otherId!}&view=design`,
    );
    await expect(choose.getByRole("link", { name: `${IN_SETUP} In setup` })).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
    expect(summary(openings)).toEqual([]);
    await choose.getByRole("link", { name: CLIENT, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/lab\\?client=${id}&view=design$`));
    await expect(workspaceHeading(page, CLIENT, id)).toBeVisible();
    await expect.poll(() => summary(openings)).toEqual([`${id} 201`]);

    // A server without the workspace: said once, and nothing offered that cannot work.
    await page.route(/\/v1\/capabilities$/, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as Record<string, unknown>;
      await route.fulfill({
        response,
        json: { ...body, design: { available: false, origin: null } },
      });
    });
    await page.goto(`/lab?client=${id}&view=design`);
    await expect(region(page)).toContainText("The design workspace isn't set up on this server.");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Design workspace");
    await expect(region(page).getByRole("button")).toHaveText(["Close"]);
    await expect(page.locator("iframe")).toHaveCount(0);
    expect(summary(openings)).toHaveLength(1);
    // ...and the Lab offers no way there.
    await page.goto(`/lab?client=${id}`);
    await expect(page.getByRole("heading", { level: 1, name: "EnmoLab" })).toBeVisible();
    await expect(rail(page).getByRole("link", { name: "Approvals" })).toBeVisible();
    await expect(rail(page).getByRole("link", { name: "Design", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Design workspace" })).toHaveCount(0);
    expect(summary(openings)).toHaveLength(1);
  } finally {
    await context.close();
  }
});

test("a workspace that stopped answering is said in plain words, and Try again recovers", async ({
  browser,
}) => {
  const { context, page } = await open(browser);
  try {
    const id = shared.clientId!;
    const openings = watchOpenings(page);
    await page.goto(`/lab?client=${id}&view=design`);
    await expect(workspaceHeading(page, CLIENT, id)).toBeVisible();

    // Opening writes the client's brand into the workspace first (and here the profile has just
    // changed too), so ENMO finds out the workspace is down before any frame opens, and says so in
    // its own words.
    await daemon.stop();
    const changed = await page.request.patch(`${API_URL}/v1/clients/${id}`, {
      data: { brandVoice: "Bold, warm and very short." },
      headers: { origin: WEB_URL },
    });
    expect(changed.ok(), await changed.text()).toBe(true);
    await region(page).getByRole("button", { name: "Reload", exact: true }).click();
    await expect(region(page).getByRole("alert")).toHaveText(NOT_ANSWERING);
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(region(page).getByRole("button", { name: "Reload" })).toHaveCount(0);
    expect(summary(openings).at(-1)).toBe(`${id} 503`);

    // Back up: Try again opens the project, with the new brand written in.
    await daemon.start();
    await region(page).getByRole("button", { name: "Try again", exact: true }).click();
    await expect(workspaceHeading(page, CLIENT, id)).toBeVisible();
    await expect(region(page).getByRole("alert")).toHaveCount(0);
    expect(summary(openings).at(-1)).toBe(`${id} 201`);
    expect(daemon.files.get(`${designProjectIdFor(id)}/ENMO-BRAND.md`)).toContain(
      "Bold, warm and very short.",
    );
  } finally {
    if (!daemon.running) await daemon.start();
    await context.close();
  }
});

test("on a phone the frame fills the width under the header, and the page never scrolls sideways", async ({
  browser,
}) => {
  const { context, page } = await open(browser, PHONE);
  try {
    const id = shared.clientId!;
    await page.goto(`/lab?client=${id}&view=design`);
    await expect(workspaceHeading(page, CLIENT, id)).toBeVisible();
    expect(await sideways(page)).toBe(0);

    const header = region(page);
    await expect(header.getByRole("heading", { level: 1 })).toBeInViewport();
    await expect(header.getByRole("button", { name: "Reload", exact: true })).toBeInViewport();
    await expect(header.getByRole("button", { name: "Close", exact: true })).toBeInViewport();

    const frame = await page.locator("iframe").boundingBox();
    const tools = await rail(page).boundingBox();
    expect(frame).not.toBeNull();
    expect(tools).not.toBeNull();
    // The whole width but the page's own margins, under the header's tools.
    expect(frame!.x).toBeGreaterThanOrEqual(8);
    expect(frame!.x + frame!.width).toBeLessThanOrEqual(PHONE.width - 8);
    expect(frame!.width).toBeGreaterThan(PHONE.width - 48);
    expect(frame!.y).toBeGreaterThanOrEqual(tools!.y + tools!.height);
    expect(frame!.height).toBeGreaterThan(300);
    expect(frame!.y + frame!.height).toBeLessThanOrEqual(PHONE.height);

    // The tools stay usable: Design is where we are, Assets leads back to the Lab.
    const design = rail(page).getByRole("link", { name: "Design", exact: true });
    await expect(design).toBeInViewport();
    await expect(design).toHaveAttribute("aria-current", "page");
    await rail(page).getByRole("link", { name: "Assets", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/lab\\?client=${id}$`));
    await expect(page.locator("iframe")).toHaveCount(0);
    expect(await sideways(page)).toBe(0);
  } finally {
    await context.close();
  }
});
