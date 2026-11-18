import type {
  BrainstormItemDto,
  CampaignDto,
  CampaignListResponse,
  CapabilitiesResponse,
  ClientDto,
  ConversationListResponse,
  LogoSetListResponse,
  TaskStatus,
  TeamActivityResponse,
} from "@enmo/shared";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { CHOOSE_CLIENT_TO_CAPTURE } from "../src/components/brainstorm/brainstorm-model";
import { KEYS_NOTE, readinessCards } from "../src/components/developer/developer-model";
import { LOGO_RIGHTS_NOTE, logoBriefHref, logoBriefText } from "../src/components/logo/logo-model";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { BRIEF_COMPOSER, signIn, toast } from "./helpers";

/*
 * The secondary screens in the shared system (full experience plan, milestone 8, part A), against
 * the mock model and mock pictures. Brainstorm works on the client in the client bar: capturing
 * comes first, then that client's saved ideas; with no client it shows everyone's, each labelled,
 * and asks for a client before capturing; switching client keeps the screen and the kind. Logo
 * ideas start from the client's name, show three directions with their note, and hand one on to
 * the client's Brief as a filled-in request that is never sent by itself. The Team lists the
 * campaigns in production, each leading to its Agents and Activity views. Developer opens with four
 * plain readiness cards built from what the server reports, and says what to do when it can't.
 */

test.describe.configure({ mode: "serial" });

const FIRST = "Ideas Cafe";
const SECOND = "Ideas Bakery";
const SECOND_NOTE = "Window display with the new loaves";
const ARABIC_NOTE = "فكرة: قهوة باردة مع الكيك";
const PLAN_TIMEOUT = 60_000;
const PHONE = { width: 390, height: 844 } as const;
/** How often the Team's Current work reads the task list (current-work-model.ts). */
const CURRENT_WORK_POLL_MS = 15_000;
/** A task in hand, as Current work counts one. */
const IN_HAND: ReadonlySet<TaskStatus> = new Set([
  "QUEUED",
  "RUNNING",
  "WAITING",
  "ESCALATED",
  "BLOCKED_BUDGET",
]);

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const shared: { state?: StorageState; firstId?: string; secondId?: string } = {};

test.afterAll(async ({ browser }) => {
  // Leave the roster as the later specs expect it: these clients are this spec's own.
  if (!shared.state) return;
  const context = await browser.newContext({ storageState: shared.state });
  try {
    for (const id of [shared.firstId, shared.secondId]) {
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
  if (!shared.state) throw new Error("The first test didn't leave a signed-in session");
  const context = await browser.newContext({
    storageState: shared.state,
    ...(viewport ? { viewport } : {}),
  });
  return { context, page: await context.newPage() };
}

async function apiGet<T>(page: Page, route: string, params?: Record<string, string>): Promise<T> {
  const response = await page.request.get(`${API_URL}/v1${route}`, { params });
  expect(response.ok(), `GET ${route} → ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}

async function apiPost<T>(page: Page, route: string, data: unknown = {}): Promise<T> {
  const response = await page.request.post(`${API_URL}/v1${route}`, {
    data,
    headers: { origin: WEB_URL },
  });
  expect(response.ok(), `POST ${route} → ${response.status()} ${await response.text()}`).toBe(true);
  return (await response.json()) as T;
}

function clientPicker(page: Page): Locator {
  return page.getByLabel("Client", { exact: true });
}

async function selectedClient(page: Page): Promise<string> {
  return clientPicker(page).evaluate(
    (select: HTMLSelectElement) => select.selectedOptions[0]?.textContent ?? "",
  );
}

async function sideways(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** The saved ideas themselves (a card holds lists of its own, its comments). */
function ideas(page: Page): Locator {
  return page.getByRole("list", { name: "Saved ideas" }).locator(":scope > li");
}

async function briefCounts(page: Page, clientId: string): Promise<number[]> {
  return [
    (await apiGet<CampaignListResponse>(page, "/campaigns", { clientId })).items.length,
    (await apiGet<ConversationListResponse>(page, "/conversations", { clientId })).items.length,
  ];
}

test("Brainstorm works on the client in the bar: capture first, then its ideas; with none, everyone's", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page, E2E_ADMIN);
  const first = await apiPost<ClientDto>(page, "/clients", {
    name: FIRST,
    timezone: "Asia/Riyadh",
  });
  const second = await apiPost<ClientDto>(page, "/clients", {
    name: SECOND,
    timezone: "Asia/Riyadh",
  });
  shared.firstId = first.id;
  shared.secondId = second.id;
  shared.state = await page.context().storageState();
  await apiPost<BrainstormItemDto>(page, "/brainstorm", {
    clientId: second.id,
    kind: "NOTE",
    title: "",
    text: SECOND_NOTE,
  });

  // No client chosen: no client column of its own, every client's ideas labelled with their
  // client, and capturing asks for a client in the bar.
  await page.goto("/brainstorm");
  await expect(page.getByRole("heading", { level: 1, name: "Brainstorm" })).toBeVisible();
  expect(await selectedClient(page)).toBe("All clients");
  await expect(page.getByRole("navigation", { name: "Clients" })).toHaveCount(0);
  const capture = page.getByRole("region", { name: "Capture an idea" });
  await expect(capture).toContainText(CHOOSE_CLIENT_TO_CAPTURE);
  await expect(capture.getByRole("button", { name: "Save note" })).toHaveCount(0);
  const theirs = ideas(page).filter({ hasText: SECOND_NOTE });
  await expect(theirs).toContainText(SECOND);
  await expect(page.getByRole("complementary", { name: "From idea to work" })).toContainText(
    "sent only when you send it",
  );

  // The client in the bar: capturing comes first, then that client's ideas only.
  await clientPicker(page).selectOption({ label: FIRST });
  await expect(page).toHaveURL(new RegExp(`/brainstorm\\?client=${first.id}$`));
  await expect(capture.getByRole("tab", { name: "Note", exact: true })).toBeVisible();
  await expect(capture.getByRole("tab", { name: "Voice note" })).toBeVisible();
  const saved = page.getByRole("region", { name: "Saved ideas" });
  expect((await capture.boundingBox())!.y).toBeLessThan((await saved.boundingBox())!.y);
  await expect(saved).toContainText("No ideas saved for this client yet.");
  await capture.getByLabel("Note").fill(ARABIC_NOTE);
  await capture.getByRole("button", { name: "Save note" }).click();
  await expect(toast(page, `Idea saved for ${FIRST}`)).toBeVisible();
  const mine = ideas(page).filter({ hasText: ARABIC_NOTE });
  await expect(mine).toBeVisible();
  // The idea's own paragraph (its checkbox's label names it too, isolated).
  await expect(mine.locator("p", { hasText: ARABIC_NOTE })).toHaveAttribute("dir", "auto");
  await expect(ideas(page).filter({ hasText: SECOND_NOTE })).toHaveCount(0);

  // Comments still work.
  await mine.getByRole("button", { name: "Comment", exact: true }).click();
  await mine.getByLabel("Add a comment").fill("Good for the summer menu");
  await mine.locator("form").getByRole("button", { name: "Comment" }).click();
  await expect(mine.getByText("Good for the summer menu")).toBeVisible();
  await expect(mine.getByRole("button", { name: "Comments (1)" })).toBeVisible();

  // The kind filter stays when the client in the bar changes, and the screen stays Brainstorm.
  await saved.getByRole("button", { name: "Notes", exact: true }).click();
  await expect(page).toHaveURL(/[?&]kind=NOTE/);
  await clientPicker(page).selectOption({ label: SECOND });
  await expect(page).toHaveURL(new RegExp(`/brainstorm\\?kind=NOTE&client=${second.id}$`));
  await expect(ideas(page).filter({ hasText: SECOND_NOTE })).toBeVisible();
  await expect(ideas(page).filter({ hasText: ARABIC_NOTE })).toHaveCount(0);

  // Chosen together, ideas become one brief from the bar that appears; one idea also has its
  // own "Turn into a brief", which opens it in its client's Brief as the composer's text.
  const theirsHere = ideas(page).filter({ hasText: SECOND_NOTE });
  await theirsHere.getByRole("checkbox").check();
  await expect(
    page.getByRole("region", { name: "Chosen ideas" }).getByRole("button", {
      name: "Turn into a brief",
    }),
  ).toBeEnabled();
  await theirsHere.getByRole("checkbox").uncheck();
  await theirsHere.getByRole("button", { name: "Turn into a brief" }).click();
  await expect(page).toHaveURL(new RegExp(`/brief\\?client=${second.id}$`));
  await expect(page.getByLabel(BRIEF_COMPOSER)).toHaveValue(new RegExp(SECOND_NOTE));

  // At phone width nothing scrolls sideways, and capturing still comes first.
  await page.setViewportSize(PHONE);
  await page.goto(`/brainstorm?client=${first.id}`);
  await expect(capture.getByRole("button", { name: "Save note" })).toBeVisible();
  await expect(ideas(page).filter({ hasText: ARABIC_NOTE })).toBeVisible();
  expect(await sideways(page)).toBe(0);
});

test("Logo ideas start from the client in the bar, and a direction goes on to its Brief unsent", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const { context, page } = await open(browser);
  try {
    const clientId = shared.firstId!;
    await page.goto(`/logo?client=${clientId}`);
    await expect(page.getByRole("heading", { level: 1, name: "Logo ideas" })).toBeVisible();
    await expect.poll(() => selectedClient(page)).toBe(FIRST);
    const name = page.getByLabel("Business name");
    await expect(name).toHaveValue(FIRST);
    await expect(name).toHaveAttribute("dir", "auto");

    // The name follows the client in the bar until someone types one; any name still works.
    await clientPicker(page).selectOption({ label: SECOND });
    await expect(page).toHaveURL(new RegExp(`/logo\\?client=${shared.secondId}$`));
    await expect(name).toHaveValue(SECOND);
    await name.fill("A Bakery Not Yet A Client");
    await clientPicker(page).selectOption({ label: FIRST });
    await expect(page).toHaveURL(new RegExp(`/logo\\?client=${clientId}$`));
    await expect(name).toHaveValue("A Bakery Not Yet A Client");
    await name.fill(FIRST);

    await page.getByRole("button", { name: "Make logo ideas" }).click();
    const set = page.getByRole("region", { name: `Logo ideas for ${FIRST}` }).first();
    await expect(set.getByRole("img")).toHaveCount(3, { timeout: 90_000 });
    await expect(set.getByText(/Making your logos…/)).toBeHidden({ timeout: 90_000 });
    await expect(set.getByRole("heading", { name: "Three directions" })).toBeVisible();
    await expect(set).toContainText(LOGO_RIGHTS_NOTE);
    // This server draws stand-ins, and each says so.
    await expect(set.getByText("Stand-in, not a logo")).toHaveCount(3);
    await expect(set.getByRole("button", { name: "Download" })).toHaveCount(0);

    const latest = (await apiGet<LogoSetListResponse>(page, "/logos")).items.find(
      (item) => item.businessName === FIRST,
    )!;
    const concept = latest.ideas[1]!.concept;
    const take = set.getByRole("link", { name: /^Take it further in Brief: direction 2 for / });
    await expect(take).toHaveAttribute("href", logoBriefHref(clientId, FIRST, concept, 1));

    // In the Brief the request is the composer's text, and nothing goes out by itself.
    const before = await briefCounts(page, clientId);
    await take.click();
    await expect(page).toHaveURL(new RegExp(`/brief\\?client=${clientId}$`));
    const composer = page.getByLabel(BRIEF_COMPOSER);
    await expect(composer).toHaveValue(logoBriefText(FIRST, concept, 1));
    const waitedUntil = Date.now() + 3_000;
    while (Date.now() < waitedUntil) {
      expect(await briefCounts(page, clientId)).toEqual(before);
      await page.waitForTimeout(500);
    }
    await expect(composer).toHaveValue(logoBriefText(FIRST, concept, 1));

    // At phone width the form and the directions fit the screen.
    await page.setViewportSize(PHONE);
    await page.goto(`/logo?client=${clientId}`);
    await expect(set.getByRole("heading", { name: "Three directions" })).toBeVisible();
    expect(await sideways(page)).toBe(0);
  } finally {
    await context.close();
  }
});

test("The Team shows the campaigns in production, each leading to its Agents and Activity", async ({
  browser,
}) => {
  test.setTimeout(PLAN_TIMEOUT + 60_000);
  const { context, page } = await open(browser);
  try {
    const clientId = shared.firstId!;
    // A brief that says everything, over a week from the day after tomorrow: no question asked.
    const { now } = await apiGet<{ now: string }>(page, "/e2e/clock");
    const day = (offset: number) =>
      new Date(Date.parse(now) + offset * 86_400_000).toISOString().slice(0, 10);
    const campaign = await apiPost<CampaignDto>(page, "/campaigns", {
      clientId,
      message: `Spring campaign for ${FIRST}: 2 statics on Instagram, ${day(2)} to ${day(8)}, push the iced line`,
    });
    let graphId = "";
    await expect
      .poll(
        async () => {
          const latest = (await apiGet<CampaignDto>(page, `/campaigns/${campaign.id}`)).latestGraph;
          graphId = latest?.status === "PROPOSED" ? latest.id : "";
          return graphId;
        },
        { timeout: PLAN_TIMEOUT, intervals: [1_000] },
      )
      .not.toBe("");

    // Two statics on the mock model are made in about five seconds once the plan is approved:
    // sooner than the page loads on a busy machine, and Current work reads the task list only
    // every CURRENT_WORK_POLL_MS. So the Team is open first, on a clock the test can move, the
    // plan is approved under it, and its next read is brought forward to land while the API still
    // has the campaign's tasks in hand. What is checked is that read, as a person would see it.
    await page.clock.install();
    await page.goto("/team");
    await expect(page.getByRole("link", { name: "View current work" })).toHaveAttribute(
      "href",
      "/team#current-work",
    );
    const work = page.getByRole("region", { name: "Current work" });
    await expect(work).toBeVisible();
    await expect(work.getByText("Loading the current work")).toHaveCount(0);

    await apiPost(page, `/task-graphs/${graphId}/approve`);
    const producing = await apiGet<CampaignDto>(page, `/campaigns/${campaign.id}`);
    expect(producing.status).toBe("PRODUCING");
    const inHand = (await apiGet<TeamActivityResponse>(page, "/team/activity")).tasks.filter(
      (task) => task.campaignId === campaign.id && IN_HAND.has(task.status),
    );
    expect(inHand.length, "the campaign's tasks in hand, by the API").toBeGreaterThan(0);

    await page.clock.fastForward(CURRENT_WORK_POLL_MS);
    const row = work
      .getByRole("list", { name: "Campaigns with agents at work" })
      .getByRole("listitem", { name: producing.name, exact: true });
    await expect(row).toContainText(FIRST);
    await expect(row.getByRole("link", { name: `Activity: ${producing.name}` })).toHaveAttribute(
      "href",
      `/brief/${campaign.id}?view=activity`,
    );
    await expect(row.getByRole("link", { name: `Agents: ${producing.name}` })).toHaveAttribute(
      "href",
      `/brief/${campaign.id}?view=agents`,
    );

    // At phone width the row fits the screen: the same read, nothing loaded again.
    const desktop = page.viewportSize()!;
    await page.setViewportSize(PHONE);
    await expect(row).toBeVisible();
    expect(await sideways(page)).toBe(0);
    await page.setViewportSize(desktop);

    await row.getByRole("link", { name: `Agents: ${producing.name}` }).click();
    await expect(page).toHaveURL(new RegExp(`/brief/${campaign.id}\\?view=agents$`));

    // Roster, Map and Teach are still the Team's three sections.
    await page.goto("/team");
    const sections = page.getByRole("tablist", { name: "Team sections" });
    await expect(sections.getByRole("tab")).toHaveText(["Roster", "Map", "Teach"]);
  } finally {
    await context.close();
  }
});

test("Developer opens with four plain readiness cards, and says what to do when the server is silent", async ({
  browser,
}) => {
  const { context, page } = await open(browser);
  try {
    const capabilities = await apiGet<CapabilitiesResponse>(page, "/capabilities");
    await page.goto("/developer");
    const ready = page.getByRole("list", { name: "What is ready" });
    const cards = readinessCards(capabilities);
    await expect(ready.getByRole("listitem")).toHaveCount(4);
    for (const card of cards) {
      const item = ready.getByRole("listitem", { name: card.title, exact: true });
      await expect(item).toContainText(card.badge);
      await expect(item).toContainText(card.note);
    }
    // This e2e server runs on stand-ins, and the cards say so.
    expect(cards.map((card) => card.badge)).toEqual([
      "Stand-in images",
      "First clip only",
      "Dry run",
      "Test numbers",
    ]);
    await expect(page.getByText(KEYS_NOTE)).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Developer" }).getByRole("tab")).toHaveText([
      "Status",
      "Health",
      "Integrations",
      "Usage",
      "Updates",
    ]);

    // The server doesn't answer: the page says so and offers to try again.
    await page.route(`${API_URL}/v1/capabilities`, (route) =>
      route.fulfill({
        status: 503,
        json: { error: { code: "INTERNAL", message: "Unavailable" } },
      }),
    );
    await page.reload();
    const readiness = page.getByRole("region", { name: "What is ready" });
    const again = readiness.getByRole("button", { name: "Try again" });
    await expect(again).toBeVisible({ timeout: 15_000 });
    await page.unroute(`${API_URL}/v1/capabilities`);
    await again.click();
    await expect(ready.getByRole("listitem")).toHaveCount(4);

    await page.setViewportSize(PHONE);
    await page.goto("/developer");
    await expect(ready.getByRole("listitem")).toHaveCount(4);
    expect(await sideways(page)).toBe(0);
  } finally {
    await context.close();
  }
});
