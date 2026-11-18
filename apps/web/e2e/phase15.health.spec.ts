import AxeBuilder from "@axe-core/playwright";
import type {
  AgentTaskDto,
  AgentTaskListResponse,
  CampaignDto,
  ChatMessageDto,
  ClientDto,
  HealthItemDto,
  HealthListResponse,
  QueueReportDto,
  SessionResponse,
  SystemEventListResponse,
  SystemOverviewDto,
  ThreadMessagesResponse,
} from "@enmo/shared";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import {
  OPS_QUEUE_NOTE,
  SETTING_VALUES_NOTE,
  utcStamp,
  worthALook,
} from "../src/components/health/health-model";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { signIn } from "./helpers";

/*
 * Developer, Health (Fixer phase 0, no AI), against the mock model and a server that was never
 * packaged. The first test reads the real server: the list shows what GET /system/health reports
 * (nothing on a clean system), "This server" says it is not a packaged build and lists the
 * settings without ever showing a secret, and an admin also gets the queues and the server's
 * events. Developer still opens on Status; the running build is said above the changelog.
 *
 * The other tests draw what the browser is handed (the API's answers are stubbed), because
 * nothing in a browser test stops a step: the mock model runs clean on this server. The second
 * checks how an open item reads on the Health tab (its cause, the playbook's words, whether Retry
 * can work, the setting), what happens when the item changed since it was read, setting one aside
 * and bringing it back, a later read that fails (the list stays and says it couldn't refresh),
 * both appearances and a phone. The third opens a real campaign's page and hands it stopped
 * steps: the newest card of a step says what the list says about the stop that stands, in the
 * Health tab's words; an older card of the same step, a stop the list doesn't know, and a list
 * that can't be read add nothing, and an API with no health list is asked once, not at every
 * event. The fourth is a web app newer than its API (no /v1/system routes, 404): the tab says it
 * couldn't read and offers to try again. The fifth is a real Manager: no queues, no events, no
 * request for either, and words that don't claim the server's own faults show in their list.
 * What the API says about a real stop is the API's own suite's to check (system-health.test.ts).
 */

test.describe.configure({ mode: "serial" });

const PHONE = { width: 390, height: 844 } as const;
const SUFFIX = Date.now().toString(36);

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const shared: { state?: StorageState; clientId?: string } = {};

test.afterAll(async ({ browser }) => {
  // Leave the roster as the later specs expect it: the client is this spec's own.
  if (!shared.state || !shared.clientId) return;
  const context = await browser.newContext({ storageState: shared.state });
  try {
    await context.request.post(`${API_URL}/v1/clients/${shared.clientId}/archive`, {
      headers: { origin: WEB_URL },
    });
  } finally {
    await context.close();
  }
});

async function open(
  browser: Browser,
  { viewport, dark = false }: { viewport?: { width: number; height: number }; dark?: boolean } = {},
) {
  if (!shared.state) throw new Error("The first test didn't leave a signed-in session");
  const context = await browser.newContext({
    storageState: shared.state,
    ...(viewport ? { viewport } : {}),
  });
  if (dark) {
    await context.addInitScript(() => {
      try {
        window.localStorage.setItem("enmo-theme", "dark");
      } catch {
        // A page without storage keeps the light appearance.
      }
    });
  }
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

async function sideways(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

function section(page: Page, name: string) {
  return page.getByRole("region", { name, exact: true });
}

/** Developer's Health tab, opened from the tab row. */
async function openHealth(page: Page) {
  await page.goto("/developer");
  const tabs = page.getByRole("tablist", { name: "Developer" });
  await tabs.getByRole("tab", { name: "Health" }).click();
  await expect(page).toHaveURL(/\/developer\?tab=health$/);
  await expect(page.getByRole("tabpanel", { name: "Health" })).toBeVisible();
  return tabs;
}

/** WCAG 2.1 A and AA findings on the page as it is now, one line each. */
async function axeProblems(page: Page, where: string): Promise<string[]> {
  const result = await new AxeBuilder({ page })
    .exclude("iframe")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return result.violations.flatMap((violation) =>
    violation.nodes.map(
      (node) => `${where}: ${violation.id} ${node.target.join(" ")} ${node.html.slice(0, 160)}`,
    ),
  );
}

test("Developer, Health shows what the server reports: what needs attention, this server, its queues and events", async ({
  page,
}) => {
  await signIn(page, E2E_ADMIN);
  shared.state = await page.context().storageState();

  const health = await apiGet<HealthListResponse>(page, "/system/health");
  const overview = await apiGet<SystemOverviewDto>(page, "/system/overview");
  const queues = await apiGet<QueueReportDto>(page, "/system/queues");
  const events = await apiGet<SystemEventListResponse>(page, "/system/events", { limit: "50" });
  const waiting = health.items.filter((item) => item.acknowledged === null);

  // Developer still opens on Status; Health is the tab after it.
  await page.goto("/developer");
  await expect(page.getByRole("list", { name: "What is ready" })).toBeVisible();
  const tabs = await openHealth(page);

  // The list is the API's: nothing on a clean system, else one row per open item.
  const attention = section(page, "Needs attention");
  if (waiting.length === 0) {
    await expect(
      attention.getByRole("heading", { level: 3, name: "Nothing needs attention." }),
    ).toBeVisible();
    await expect(attention).toContainText(
      "Stopped work, settings that hold the server back and the server's own faults show here.",
    );
  } else {
    await expect(
      attention.getByRole("list", { name: "Needs attention" }).locator(":scope > li"),
    ).toHaveCount(waiting.length);
    await expect(attention).toContainText(waiting[0]!.title);
  }

  // This server: never packaged, when it started, and the settings worth a look.
  expect(overview.build).toBeNull();
  const server = section(page, "This server");
  await expect(server).toContainText("Not a packaged build");
  await expect(server).toContainText("not stamped");
  await expect(server).toContainText(utcStamp(overview.startedAt));
  const look = server.getByRole("list", { name: "Worth a look" }).getByRole("listitem");
  await expect(look).toHaveCount(worthALook(overview.settings).length);
  // This e2e server runs on stand-in agents, and the setting says so.
  await expect(look.filter({ hasText: "LLM_PROVIDER" })).toContainText("Stand-in");
  await expect(server).toContainText(SETTING_VALUES_NOTE);

  // Every setting sits behind a disclosure the keyboard opens; a secret only reads "hidden".
  const all = server.getByRole("button", { name: `All settings (${overview.settings.length})` });
  const table = server.getByRole("table", { name: "All settings, by group" });
  await expect(all).toHaveAttribute("aria-expanded", "false");
  await expect(table).toBeHidden();
  await all.focus();
  await page.keyboard.press("Enter");
  await expect(all).toHaveAttribute("aria-expanded", "true");
  await expect(table).toBeVisible();
  const secret = overview.settings.find((row) => row.state === "set" && row.value === null);
  expect(secret, "a setting that is set and never shown").toBeDefined();
  await expect(
    table.getByRole("row").filter({ has: page.getByText(secret!.name, { exact: true }) }),
  ).toContainText("hidden");
  await expect(server).not.toContainText(E2E_ADMIN.password);

  // An admin also gets the queues and the server's own events.
  const queueSection = section(page, "Queues");
  await expect(
    queueSection.getByRole("list", { name: "Queues" }).locator(":scope > li"),
  ).toHaveCount(queues.queues.length);
  await expect(queueSection).toContainText(OPS_QUEUE_NOTE);
  await expect(
    queueSection.getByRole("list", { name: "Timed jobs" }).getByRole("listitem"),
  ).toHaveCount(queues.schedulers.length);
  // The newest event the API lists; on a server just started, that is its own start.
  const recent = section(page, "Recent events");
  expect(events.items.length).toBeGreaterThan(0);
  await expect(recent.getByRole("listitem").first()).toBeVisible();
  await expect(recent).toContainText(events.items[0]!.message);
  if (events.items.length < 50) {
    // Everything recorded so far is listed, the start included.
    await expect(recent).toContainText("The API started (not a packaged build).");
  }

  // The build the API runs is said above the changelog.
  await tabs.getByRole("tab", { name: "Updates" }).click();
  await expect(page.getByRole("tabpanel", { name: "Updates" })).toContainText(
    "Running build: not a packaged build",
  );

  // On a phone the tab, with every setting open, never scrolls sideways.
  await page.setViewportSize(PHONE);
  await page.goto("/developer?tab=health");
  await expect(server).toContainText("Not a packaged build");
  await all.click();
  // Stacked into cards at this width, so it is found by what it holds, not as a table.
  await expect(server.getByText(secret!.name, { exact: true })).toBeVisible();
  await expect(section(page, "Recent events").getByRole("listitem").first()).toBeVisible();
  expect(await sideways(page)).toBe(0);
});

/* ── A list the browser is handed ───────────────────────────────────────────────────────────── */

const STOPPED: HealthItemDto = {
  id: "agent-task:e2e-task",
  fingerprint: "escalated@2026-11-14T08:00:00.000Z",
  cause: "setting",
  source: "alert",
  kind: "escalated",
  title: "p1's copy stopped: the Copywriter needs you.",
  explanation:
    "The model provider refused the server's key (HTTP 401). Retry cannot work until ANTHROPIC_API_KEY is corrected in the server's settings and the server is restarted.",
  playbook: "provider.key-refused",
  retry: "cannot",
  retryNote: null,
  setting: "ANTHROPIC_API_KEY",
  entityType: "AgentTask",
  entityId: "e2e-task",
  clientId: null,
  campaignId: "e2e-campaign",
  postId: null,
  href: "/brief/e2e-campaign",
  action: null,
  acknowledged: null,
  createdAt: "2026-11-14T08:00:00.000Z",
};

const RENDERS: HealthItemDto = {
  ...STOPPED,
  id: "agent-task:e2e-shots",
  cause: "work",
  title: "p2's pictures stopped: the Visual Director needs you.",
  explanation:
    "The reviewer rejected every take of at least one shot. Keep the best takes to send the post on as it is, or Retry to have the shots made again.",
  playbook: "visuals.weak-takes",
  retry: "may_pass",
  retryNote: "Retry has every shot of this post made again, which uses the image provider again.",
  setting: null,
  entityId: "e2e-shots",
};

const VIDEO_MODEL: HealthItemDto = {
  ...STOPPED,
  id: "setting:video-model",
  fingerprint: "setting:video-model",
  source: "setting",
  kind: null,
  title: "No video model is set, so every video is made of still pictures.",
  explanation: "Set HIGGSFIELD_VIDEO_MODEL in the server's settings and restart.",
  playbook: null,
  retry: null,
  setting: "HIGGSFIELD_VIDEO_MODEL",
  entityType: "Setting",
  entityId: null,
  campaignId: null,
  href: "/developer?tab=health",
  acknowledged: { by: "Rana", at: "2026-11-14T09:00:00.000Z" },
};

const HANDED = [STOPPED, RENDERS, VIDEO_MODEL];

/** The page's own requests come from another origin than the API they are stubbed for. */
const CORS = {
  "access-control-allow-origin": WEB_URL,
  "access-control-allow-credentials": "true",
};

/** What an API answers for a route it doesn't have, as one from before the health list would. */
const ROUTE_NOT_FOUND = { error: { code: "NOT_FOUND", message: "Route not found" } };

interface HandedList {
  /** How many times the page read the list. */
  reads: number;
  /** While true, "Set aside" is refused as changed since it was read (409), as the API does. */
  refuse: boolean;
  /** While true, reading the list fails as an API that is down does (503). */
  down: boolean;
}

/**
 * Hands the page HANDED as the health list and answers "Set aside" and "Bring back" the way the
 * API does: with the list as it stands after, open items first.
 */
async function handList(page: Page): Promise<HandedList> {
  const list: HandedList = { reads: 0, refuse: true, down: false };
  let items: HealthItemDto[] = HANDED;
  const answer = (): HealthListResponse => ({
    items: [
      ...items.filter((item) => item.acknowledged === null),
      ...items.filter((item) => item.acknowledged !== null),
    ],
  });
  const idOf = (body: unknown) => (body as { id: string }).id;
  await page.route(`${API_URL}/v1/system/health`, (route) => {
    list.reads += 1;
    if (list.down) {
      return route.fulfill({
        status: 503,
        json: { error: { code: "UNAVAILABLE", message: "Unavailable" } },
        headers: CORS,
      });
    }
    return route.fulfill({ json: answer(), headers: CORS });
  });
  await page.route(`${API_URL}/v1/system/health/acknowledge`, (route) => {
    if (list.refuse) {
      return route.fulfill({
        status: 409,
        json: { error: { code: "CONFLICT", message: "This has changed since you looked" } },
        headers: CORS,
      });
    }
    const id = idOf(route.request().postDataJSON());
    items = items.map((item) =>
      item.id === id
        ? { ...item, acknowledged: { by: "Samir", at: "2026-11-15T07:00:00.000Z" } }
        : item,
    );
    return route.fulfill({ json: answer(), headers: CORS });
  });
  await page.route(`${API_URL}/v1/system/health/unacknowledge`, (route) => {
    const id = idOf(route.request().postDataJSON());
    items = items.map((item) => (item.id === id ? { ...item, acknowledged: null } : item));
    return route.fulfill({ json: answer(), headers: CORS });
  });
  return list;
}

/** The fold that holds what was set aside, whatever its count. */
function setAside(page: Page) {
  const fold = page.getByRole("region", { name: /^Set aside \(\d+\)$/ });
  return {
    button: fold.getByRole("button", { name: /^Set aside \(\d+\)$/ }),
    rows: fold.getByRole("list", { name: "Set aside" }).getByRole("listitem"),
  };
}

test("an open item says its cause, the playbook's words and whether Retry can work; a stale one says it changed", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { context, page } = await open(browser);
  try {
    const list = await handList(page);
    await openHealth(page);
    const attention = section(page, "Needs attention");
    const rows = attention.getByRole("list", { name: "Needs attention" }).locator(":scope > li");
    await expect(rows).toHaveCount(2);

    // Only the causes on the list are explained above it.
    await expect(attention.getByRole("term")).toHaveText(["Stuck work:", "A setting:"]);
    await expect(attention.getByRole("definition")).toHaveText([
      "Something in the app moves it.",
      "Changed in the server's settings or the client's accounts.",
    ]);

    // A stop a setting causes: the cause, the playbook's words, the verdict and the setting.
    const stopped = rows.filter({ hasText: STOPPED.title });
    await expect(stopped).toContainText("A setting");
    await expect(stopped).toContainText(STOPPED.explanation!);
    await expect(stopped).toContainText("Retry cannot work");
    await expect(stopped).toContainText("Setting:");
    await expect(stopped.locator("code")).toHaveText("ANTHROPIC_API_KEY");
    await expect(stopped.getByRole("link", { name: "Open thread" })).toHaveAttribute(
      "href",
      "/brief/e2e-campaign",
    );

    // A stop Retry may get past, with what Retry costs.
    const renders = rows.filter({ hasText: RENDERS.title });
    await expect(renders).toContainText("Stuck work");
    await expect(renders).toContainText("Retry may pass");
    await expect(renders).toContainText(RENDERS.retryNote!);
    await expect(renders).not.toContainText("Setting:");

    // It changed since it was read: the page says so and reads the list again.
    const readsBefore = list.reads;
    const putAside = stopped.getByRole("button", { name: `Set aside: ${STOPPED.title}` });
    await putAside.click();
    await expect(attention.getByRole("alert")).toHaveText("This changed since you looked.");
    await expect.poll(() => list.reads).toBeGreaterThan(readsBefore);
    await expect(rows).toHaveCount(2);

    // What was set aside is folded away until asked for, by the keyboard too.
    const aside = setAside(page);
    await expect(aside.button).toHaveText(/^Set aside \(1\)/);
    await expect(aside.button).toHaveAttribute("aria-expanded", "false");
    await expect(aside.rows).toHaveCount(0);
    await aside.button.focus();
    await page.keyboard.press("Enter");
    await expect(aside.button).toHaveAttribute("aria-expanded", "true");
    await expect(aside.rows).toHaveCount(1);
    await expect(aside.rows).toContainText(VIDEO_MODEL.title);
    await expect(aside.rows).toContainText("Set aside by Rana, 14 Nov");
    await expect(
      aside.rows.getByRole("button", { name: `Bring back: ${VIDEO_MODEL.title}` }),
    ).toBeVisible();
    // It points at this very tab, so it offers no link to it.
    await expect(aside.rows.getByRole("link")).toHaveCount(0);

    // Set aside for good this time: it leaves the list, with who did it and when.
    list.refuse = false;
    await putAside.click();
    await expect(rows).toHaveCount(1);
    await expect(attention.getByRole("alert")).toHaveCount(0);
    await expect(aside.button).toHaveText(/^Set aside \(2\)/);
    const mine = aside.rows.filter({ hasText: STOPPED.title });
    await expect(mine).toContainText("Set aside by Samir, 15 Nov");

    // And brought back: it is on the list again, as it was.
    await mine.getByRole("button", { name: `Bring back: ${STOPPED.title}` }).click();
    await expect(rows).toHaveCount(2);
    await expect(stopped).toContainText("Retry cannot work");
    await expect(aside.button).toHaveText(/^Set aside \(1\)/);

    // A later read fails (the refusal makes the page read again, and the API is down by then):
    // the list stays, and a line says it couldn't refresh and when what is shown was read.
    list.down = true;
    list.refuse = true;
    await putAside.click();
    const stale = attention.getByRole("status").filter({ hasText: "Couldn't refresh." });
    await expect(stale).toContainText(
      /^Couldn't refresh\. Showing what was read at \d{1,2} \w{3,4} \d{4} \d{2}:\d{2} UTC\./,
      { timeout: 20_000 },
    );
    await expect(rows).toHaveCount(2);
    expect(await axeProblems(page, "light")).toEqual([]);

    // Asked to try again once the API answers: the line goes, the list is the one just read.
    list.down = false;
    await stale.getByRole("button", { name: "Try again" }).click();
    await expect(stale).toHaveCount(0);
    await expect(rows).toHaveCount(2);
  } finally {
    await context.close();
  }

  // The dark appearance, on a phone: readable, and nothing off the side.
  const phone = await open(browser, { viewport: PHONE, dark: true });
  try {
    await handList(phone.page);
    await phone.page.goto("/developer?tab=health");
    await expect(
      section(phone.page, "Needs attention")
        .getByRole("list", { name: "Needs attention" })
        .locator(":scope > li"),
    ).toHaveCount(2);
    await setAside(phone.page).button.click();
    await expect(section(phone.page, "Recent events").getByRole("listitem").first()).toBeVisible();
    expect(await sideways(phone.page)).toBe(0);
    expect(await axeProblems(phone.page, "dark, phone")).toEqual([]);
  } finally {
    await phone.context.close();
  }
});

/* ── A stopped step on a campaign's page ────────────────────────────────────────────────────── */

const KNOWN_STOP = "e2e-known-stop";
const UNKNOWN_STOP = "e2e-unknown-stop";

/** A step the Arsenal handed to a person, as GET /campaigns/:id/tasks lists one. */
function stoppedTask(id: string, postRef: string): AgentTaskDto {
  const at = "2026-11-14T08:00:00.000Z";
  return {
    id,
    graphId: "e2e-graph",
    nodeKey: id,
    agent: "COPYWRITER",
    action: "write",
    postId: null,
    postRef,
    dependsOn: [],
    status: "ESCALATED",
    revision: 0,
    contractAttempts: 3,
    feedback: null,
    error: null,
    queuedAt: at,
    startedAt: at,
    finishedAt: at,
    createdAt: at,
    updatedAt: at,
  };
}

/** One stop of a step as the chat holds it: the escalation message that draws its card. */
function escalation(
  threadId: string,
  taskId: string,
  postRef: string,
  at: string,
  reason = "REFUSED",
): ChatMessageDto {
  return {
    id: `e2e-escalation-${taskId}-${reason.toLowerCase()}`,
    threadId,
    role: "AGENT",
    agent: "MANAGER",
    author: null,
    content: "",
    kind: "ESCALATION",
    payload: {
      taskId,
      agent: "COPYWRITER",
      action: "write",
      postId: null,
      postRef,
      reason,
      issues: [],
    },
    createdAt: at,
    updatedAt: at,
  };
}

/**
 * What the health list says about the first of them, in the stop that stands (its time is the
 * moment the task was handed over, stoppedTask's finishedAt); it has no item for the second.
 */
const REFUSED: HealthItemDto = {
  ...STOPPED,
  id: `agent-task:${KNOWN_STOP}`,
  cause: "work",
  explanation:
    "The model refused to answer this request. Retry sends the same request, so it will most likely refuse again. What it was given (the brief, the script) has to change first.",
  playbook: "model.refused",
  retry: "unlikely",
  setting: null,
  entityId: KNOWN_STOP,
};

test("a stopped step on a campaign's page says what the playbook says, in the Health tab's words", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { context, page } = await open(browser);
  try {
    const client = await apiPost<ClientDto>(page, "/clients", {
      name: `Health Cafe ${SUFFIX}`,
      timezone: "Asia/Riyadh",
    });
    shared.clientId = client.id;
    const campaign = await apiPost<CampaignDto>(page, "/campaigns", {
      clientId: client.id,
      message: "One static on Instagram next week for the iced line",
    });

    // The campaign is real. Its page is handed two stopped steps after what the thread holds. The
    // first stopped twice: on its rules, and after a Retry because the model refused.
    const real = await apiGet<ThreadMessagesResponse>(
      page,
      `/threads/${campaign.threadId}/messages`,
    );
    const earlier = new Date(Date.now() + 3_000_000).toISOString();
    const at = new Date(Date.now() + 3_600_000).toISOString();
    const handed = [
      ...real.items,
      escalation(campaign.threadId, KNOWN_STOP, "p1", earlier, "INVALID_OUTPUT"),
      escalation(campaign.threadId, KNOWN_STOP, "p1", at),
      escalation(campaign.threadId, UNKNOWN_STOP, "p2", at),
    ];
    await page.route(`${API_URL}/v1/threads/${campaign.threadId}/messages`, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({
            json: { items: handed } satisfies ThreadMessagesResponse,
            headers: CORS,
          })
        : route.fallback(),
    );
    let taskReads = 0;
    await page.route(`${API_URL}/v1/campaigns/${campaign.id}/tasks`, (route) => {
      taskReads += 1;
      return route.fulfill({
        json: {
          items: [stoppedTask(KNOWN_STOP, "p1"), stoppedTask(UNKNOWN_STOP, "p2")],
        } satisfies AgentTaskListResponse,
        headers: CORS,
      });
    });
    // One query serves every card on the page: what it asks for is recorded. `older` makes the
    // API one from before the health list, which has no such route.
    const asked: string[] = [];
    const api = { older: false, refusals: 0 };
    await page.route(
      (url) => url.pathname === "/v1/system/health",
      (route) => {
        asked.push(new URL(route.request().url()).search);
        if (api.older) {
          api.refusals += 1;
          return route.fulfill({ status: 404, json: ROUTE_NOT_FOUND, headers: CORS });
        }
        return route.fulfill({
          json: { items: [REFUSED] } satisfies HealthListResponse,
          headers: CORS,
        });
      },
    );

    await page.goto(`/brief/${campaign.id}`);
    // The step's two cards, in the order they were written; the list's words are about the stop
    // that stands, so only the newer card has them.
    const cards = page.getByRole("region", { name: "Escalation: Copywriter on p1" });
    await expect(cards).toHaveCount(2);
    const before = cards.first();
    const known = cards.last();
    await expect(known).toContainText("The model refused.");
    await expect(known).toContainText(REFUSED.explanation!);
    await expect(known).toContainText("Retry is unlikely to pass");
    // What the buttons do is as it was: Retry is still the card's way out.
    await expect(known.getByRole("button", { name: "Retry" })).toBeVisible();
    // The older card keeps its own reason and says nothing about a stop that isn't its own.
    await expect(before).toContainText("Output kept failing its contract.");
    await expect(before).not.toContainText("Retry is unlikely to pass");
    await expect(before).not.toContainText("has to change first");

    // A stop the health list has nothing on adds nothing to its card.
    const unknown = page.getByRole("region", { name: "Escalation: Copywriter on p2" });
    await expect(unknown.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(unknown).not.toContainText("Retry is unlikely to pass");
    await expect(unknown).not.toContainText("has to change first");

    // An API from before the health list: the cards are as they always were, and nothing on the
    // page says a read failed.
    api.older = true;
    await page.reload();
    await expect(known.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect.poll(() => api.refusals).toBeGreaterThan(0);
    await expect(known).toContainText("The model refused.");
    await expect(known).not.toContainText("Retry is unlikely to pass");
    await expect(known).not.toContainText("has to change first");
    await expect(page.getByRole("list", { name: "Conversation" }).getByRole("alert")).toHaveCount(
      0,
    );
    await expect(unknown.getByRole("button", { name: "Retry" })).toBeVisible();

    // And it is asked once, not again at every event: a new message in the chat makes the page
    // read the campaign's tasks again, and the health list is left alone.
    const refusals = api.refusals;
    const readsBefore = taskReads;
    await apiPost(page, `/threads/${campaign.threadId}/messages`, {
      content: "Make it the iced latte, please",
    });
    await expect.poll(() => taskReads, { timeout: 20_000 }).toBeGreaterThan(readsBefore);
    // A request for the health list would have left with the one for the tasks: give it time to
    // arrive before saying none was made.
    await page.waitForTimeout(1_000);
    await expect(known.getByRole("button", { name: "Retry" })).toBeVisible();
    expect(api.refusals).toBe(refusals);

    // The page only ever asked for this campaign's health, not for a step's or for everything.
    expect(asked.length).toBeGreaterThan(0);
    expect(new Set(asked)).toEqual(new Set([`?campaignId=${campaign.id}`]));
  } finally {
    await context.close();
  }
});

test("with an API from before the health list, the tab says it couldn't read and offers to try again", async ({
  browser,
}) => {
  const { context, page } = await open(browser);
  try {
    const api = { older: true };
    await page.route(
      (url) => url.pathname.startsWith("/v1/system/"),
      (route) =>
        api.older
          ? route.fulfill({ status: 404, json: ROUTE_NOT_FOUND, headers: CORS })
          : route.fallback(),
    );
    await openHealth(page);

    // Each section says what it couldn't read, with its own way to ask again.
    const attention = section(page, "Needs attention");
    const server = section(page, "This server");
    const older =
      "The API doesn't know this request. It may be an older version than the web app: deploy them together.";
    await expect(attention.getByRole("alert")).toHaveText(
      `The health list couldn't be read. ${older}`,
    );
    await expect(server.getByRole("alert")).toHaveText(
      `The server didn't say how it is set up. ${older}`,
    );
    for (const name of ["Queues", "Recent events"]) {
      await expect(section(page, name).getByRole("button", { name: "Try again" })).toBeVisible();
    }

    // The API has the routes again: Try again reads each section.
    api.older = false;
    await attention.getByRole("button", { name: "Try again" }).click();
    await expect(attention.getByRole("alert")).toHaveCount(0);
    await expect(
      attention
        .getByRole("heading", { level: 3, name: "Nothing needs attention." })
        .or(attention.getByRole("list", { name: "Needs attention" })),
    ).toBeVisible();
    await server.getByRole("button", { name: "Try again" }).click();
    await expect(server).toContainText("Not a packaged build");
  } finally {
    await context.close();
  }
});

test("a Manager's Health tab has no queues or events, never asks for them, and says an admin sees more", async ({
  browser,
}) => {
  const admin = await open(browser);
  let managerId: string | undefined;
  try {
    // A Manager joins the way an invited teammate does (through the API, as phase6 does).
    const { token } = await apiPost<{ token: string }>(admin.page, "/invites", {
      email: `manager.health.${SUFFIX}@enmo.test`,
      role: "MANAGER",
    });
    const invited = await browser.newContext();
    try {
      const accepted = await invited.request.post(`${API_URL}/v1/invites/${token}/accept`, {
        data: { name: "Health tab manager", password: "enmo-health-pass-123" },
        headers: { origin: WEB_URL },
      });
      expect(accepted.ok(), await accepted.text()).toBe(true);
      managerId = ((await accepted.json()) as SessionResponse).user.id;
      // The first sign-in prompt is answered the way "not now" answers it.
      const welcomed = await invited.request.post(`${API_URL}/v1/auth/welcomed`, {
        headers: { origin: WEB_URL },
      });
      expect(welcomed.ok(), await welcomed.text()).toBe(true);

      const page = await invited.newPage();
      const asked: string[] = [];
      page.on("request", (request) => asked.push(new URL(request.url()).pathname));
      const sent = await apiGet<HealthListResponse>(page, "/system/health");
      await openHealth(page);

      // A Manager is shown the list and this server.
      const attention = section(page, "Needs attention");
      await expect(section(page, "This server")).toContainText("Not a packaged build");
      if (sent.items.every((item) => item.acknowledged !== null)) {
        // Nothing open in what a Manager is sent. The server's own faults are not in it, so the
        // page doesn't say they show here; it says who sees them.
        await expect(
          attention.getByRole("heading", { level: 3, name: "Nothing needs attention." }),
        ).toBeVisible();
        await expect(attention).toContainText(
          "Stopped work and settings that hold the server back show here. An admin also sees the server's own faults here.",
        );
        await expect(attention).not.toContainText("the server's own faults show here");
      } else {
        await expect(attention.getByRole("list", { name: "Needs attention" })).toBeVisible();
      }

      // No queues and no events on the page, and no request for either.
      await expect(section(page, "Queues")).toHaveCount(0);
      await expect(section(page, "Recent events")).toHaveCount(0);
      expect(asked).toContain("/v1/system/health");
      expect(asked).toContain("/v1/system/overview");
      expect(
        asked.filter((path) => path === "/v1/system/queues" || path === "/v1/system/events"),
      ).toEqual([]);
    } finally {
      await invited.close();
    }
  } finally {
    // The account is this spec's own: it is switched off so later specs meet the team they expect.
    if (managerId) {
      const off = await admin.page.request.patch(`${API_URL}/v1/users/${managerId}`, {
        data: { isActive: false },
        headers: { origin: WEB_URL },
      });
      expect(off.ok(), await off.text()).toBe(true);
    }
    await admin.context.close();
  }
});
