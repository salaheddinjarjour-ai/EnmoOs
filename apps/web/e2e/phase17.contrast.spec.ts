import AxeBuilder from "@axe-core/playwright";
import type {
  AssetListResponse,
  CampaignDto,
  ClientDto,
  PostListResponse,
  StartConversationResponse,
} from "@enmo/shared";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { signIn } from "./helpers";

/*
 * Colour contrast with counts on screen (milestone 8). The bell's badge, the top menu's counts and
 * a project card's "to review" only show once something waits on someone, so the emptier runs
 * never measured them. And axe leaves a single character unmeasured (too short to tell whether it
 * is text), so a count must have two digits to be checked at all, as it had in the full suite.
 * Here ten posts wait for approval (EnmoLab's count; the bell green, unless an earlier spec left
 * something redder), then ten Instagram tokens run out in three days (the bell red). With those on
 * screen, axe's color-contrast rule finds nothing on Home, Clients, Overview, Developer and a
 * conversation with a picture, at desktop and phone size, light and dark. And with a long client
 * name among the rest, Home and the Clients list don't scroll sideways on a phone.
 */

test.describe.configure({ mode: "serial" });

const CLIENT = "Contrast Corner Coffee";
// Long enough to be shortened in a card: one in Arabic, one in English.
const LONG_ARABIC = "مقهى الميناء للقهوة المختصة والمشروبات الباردة على شاطئ البحر";
const LONG_ENGLISH = "The Harbourside Speciality Coffee Roastery and Cold Brew Bar";
const DAY_MS = 86_400_000;
/** Posts waiting, and tokens running out: two digits on every count. */
const COUNT = 10;
/** A count axe measures: two characters at least ("10", "99+"). */
const TWO_DIGITS = /^(\d{2,}|\d+\+)$/;
const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
] as const;
type Size = (typeof SIZES)[number];
type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const shared: { state?: StorageState; ids: string[]; threadPath?: string } = { ids: [] };

test.afterAll(async ({ browser }) => {
  // Archived, these clients raise no alert and leave the roster as the later specs expect it.
  if (!shared.state) return;
  const context = await browser.newContext({ storageState: shared.state });
  try {
    for (const id of shared.ids) {
      await context.request.post(`${API_URL}/v1/clients/${id}/archive`, {
        headers: { origin: WEB_URL },
      });
    }
  } finally {
    await context.close();
  }
});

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

async function open(browser: Browser, size: Size, dark: boolean) {
  const context = await browser.newContext({
    storageState: shared.state,
    viewport: { width: size.width, height: size.height },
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

/** The bell, once it counts something. */
function bell(page: Page) {
  return page.getByRole("button", { name: /^Notifications, \d+ need attention$/ });
}

/** Opens a screen and waits for what it shows when ready, the bell's count and EnmoLab's. */
async function reach(page: Page, path: string): Promise<void> {
  await page.goto(path);
  const ready = path.startsWith("/brief/c/")
    ? page.getByRole("img", { name: "Picture, version 1" }).first()
    : page.getByRole("heading", { level: 1 }).first();
  await expect(ready).toBeVisible({ timeout: 30_000 });
  await expect(bell(page).locator("[data-tone]")).toHaveText(TWO_DIGITS, { timeout: 15_000 });
  await expect(
    page.getByRole("link", { name: /^EnmoLab.*waiting on you$/ }).locator("span[aria-hidden]"),
  ).toHaveText(TWO_DIGITS);
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => undefined);
}

/** color-contrast findings on the page as it is now, one line each with axe's own numbers. */
async function contrastProblems(page: Page, where: string): Promise<string[]> {
  const result = await new AxeBuilder({ page })
    .exclude("iframe")
    .withRules(["color-contrast"])
    .analyze();
  return result.violations.flatMap((violation) =>
    violation.nodes.map(
      (node) =>
        `${where}: ${node.target.join(" ")} ${node.html.slice(0, 200)} (${(node.failureSummary ?? "").split("\n").slice(1).join(" ").trim()})`,
    ),
  );
}

async function sideways(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** Checks each screen at both sizes in both appearances; the bell's tone, when one is named. */
async function check(browser: Browser, paths: readonly string[], tone?: string): Promise<string[]> {
  const found: string[] = [];
  for (const size of SIZES) {
    for (const dark of [false, true]) {
      for (const path of paths) {
        const where = `${size.name}${dark ? " dark" : ""} ${path}`;
        const { context, page } = await open(browser, size, dark);
        try {
          await reach(page, path);
          if (tone) {
            await expect(bell(page).locator("[data-tone]")).toHaveAttribute("data-tone", tone);
          }
          found.push(...(await contrastProblems(page, where)));
        } finally {
          await context.close();
        }
      }
    }
  }
  return found;
}

test("posts wait for approval and a picture is in a conversation", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, E2E_ADMIN);
  shared.state = await page.context().storageState();
  const client = await apiPost<ClientDto>(page, "/clients", {
    name: CLIENT,
    timezone: "Asia/Riyadh",
    enabledPlatforms: ["INSTAGRAM"],
  });
  shared.ids.push(client.id);
  for (const name of [LONG_ARABIC, LONG_ENGLISH]) {
    shared.ids.push((await apiPost<ClientDto>(page, "/clients", { name })).id);
  }

  // A picture from a conversation (the mock draws it at once).
  const started = await apiPost<StartConversationResponse>(page, "/conversations", {
    clientId: client.id,
    message: "Make a picture of an iced latte on a wooden table",
    intent: "image",
  });
  shared.threadPath = `/brief/c/${started.conversation!.threadId}`;
  await expect
    .poll(
      async () =>
        (
          await apiGet<AssetListResponse>(page, "/assets", {
            clientId: client.id,
            role: "STANDALONE",
          })
        ).items.filter((asset) => asset.status === "READY").length,
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0);

  // Static posts, made by the test pipeline and waiting for the viewer's approval.
  const { now } = await apiGet<{ now: string }>(page, "/e2e/clock");
  const day = (offset: number) =>
    new Date(Date.parse(now) + offset * DAY_MS).toISOString().slice(0, 10);
  const campaign = await apiPost<CampaignDto>(page, "/campaigns", {
    clientId: client.id,
    message: `Spring campaign for ${CLIENT}: ${COUNT} statics on Instagram, ${day(2)} to ${day(8)}, push the iced latte`,
  });
  let graphId = "";
  await expect
    .poll(
      async () => {
        const latest = (await apiGet<CampaignDto>(page, `/campaigns/${campaign.id}`)).latestGraph;
        graphId = latest?.status === "PROPOSED" ? latest.id : "";
        return graphId;
      },
      { timeout: 60_000, intervals: [1_000] },
    )
    .not.toBe("");
  await apiPost(page, `/task-graphs/${graphId}/approve`);
  await expect
    .poll(
      async () =>
        (await apiGet<PostListResponse>(page, "/posts", { campaignId: campaign.id })).items.map(
          (post) => post.status,
        ),
      { timeout: 180_000, intervals: [2_000] },
    )
    .toEqual(Array.from({ length: COUNT }, () => "PENDING_APPROVAL"));
});

test("the counts read in both appearances while posts wait for approval", async ({ browser }) => {
  test.setTimeout(180_000);
  const found = await check(browser, ["/home", "/clients"]);
  expect(found, found.join("\n")).toEqual([]);
});

test("the counts read in both appearances with an alert in red", async ({ browser }) => {
  test.setTimeout(420_000);
  const { context, page } = await open(browser, SIZES[0], false);
  try {
    // Pasted Instagram tokens that run out in three days: an open alert each, the bell's red.
    const { now } = await apiGet<{ now: string }>(page, "/e2e/clock");
    for (let index = 0; index < COUNT; index += 1) {
      await apiPost(page, `/clients/${shared.ids[0]}/social-accounts`, {
        platform: "INSTAGRAM",
        externalId: `178414000000007${String(index).padStart(2, "0")}`,
        handle: `contrast.corner.${index}`,
        accessToken: `e2e-contrast-expiring-page-token-${index}`,
        tokenExpiresAt: new Date(Date.parse(now) + 3 * DAY_MS).toISOString(),
      });
    }
  } finally {
    await context.close();
  }
  const found = await check(
    browser,
    ["/home", "/clients", "/command", "/developer", shared.threadPath!],
    "red",
  );
  expect(found, found.join("\n")).toEqual([]);
});

test("Home and the Clients list fit a phone with long client names among the rest", async ({
  browser,
}) => {
  const { context, page } = await open(browser, SIZES[1], false);
  try {
    for (const path of ["/clients", "/home"]) {
      await page.goto(path);
      const card = page
        .getByRole("article")
        .filter({ has: page.getByRole("heading", { name: LONG_ARABIC, exact: true }) });
      await expect(card).toBeVisible();
      expect(await sideways(page), `${path} scrolls sideways`).toBeLessThanOrEqual(1);
      // The name is shortened inside its card, not spilled past it.
      const name = card.getByRole("link", { name: LONG_ARABIC, exact: true });
      expect(
        await name.evaluate((link) => link.scrollWidth > link.clientWidth),
        "the long name is shortened",
      ).toBe(true);
    }
  } finally {
    await context.close();
  }
});
