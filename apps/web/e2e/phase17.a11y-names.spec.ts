import AxeBuilder from "@axe-core/playwright";
import type {
  ApprovalListResponse,
  AssetListResponse,
  CampaignDto,
  ClientDto,
  PostListResponse,
} from "@enmo/shared";
import { expect, test, type Page } from "@playwright/test";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { BRIEF_COMPOSER, scheduleAtOnce, signIn } from "./helpers";

/*
 * Names that say what a control shows, and focus a keyboard user can see (milestone 8): axe's
 * label-content-name-mismatch, run on the screens where it was found. A calendar chip of a test
 * run whose time came (month grid and phone agenda), EnmoLab with a post and a picture from a
 * conversation, and that picture's versions in the drawer. Then Brief's starters and Results' date
 * fields, which must look different with the keyboard's focus on them.
 */

test.describe.configure({ mode: "serial" });

const CLIENT = "Name Check Cafe";
const DAY_MS = 86_400_000;
const PHONE = { width: 390, height: 844 } as const;

const shared: { clientId?: string; month?: string } = {};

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

/** The label-content-name-mismatch findings on the page as it is now, one line each. */
async function nameMismatches(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page })
    .withRules(["label-content-name-mismatch"])
    .analyze();
  const found: string[] = [];
  for (const violation of result.violations) {
    for (const node of violation.nodes) {
      // What the element shows, as a failure message can say it.
      const shown = await page
        .locator(String(node.target[0]))
        .first()
        .evaluate((element) => JSON.stringify(element.textContent))
        .catch(() => "?");
      found.push(`${node.target.join(" ")}: ${node.html.slice(0, 300)} shows ${shown}`);
    }
  }
  return found;
}

/** Whether an element looks different with the keyboard's focus on it (outline, ring, border). */
async function focusShows(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((query) => {
    const element = document.querySelector<HTMLElement>(query)!;
    const boxes = [element, element.parentElement, element.parentElement?.parentElement].filter(
      (box): box is HTMLElement => box instanceof HTMLElement,
    );
    const look = () =>
      boxes
        .map((box) => {
          const style = getComputedStyle(box);
          const outline =
            style.outlineStyle === "none" || style.outlineWidth === "0px"
              ? "no outline"
              : `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`;
          return [outline, style.boxShadow, style.borderTopColor, style.backgroundColor].join("|");
        })
        .join(" / ");
    element.blur();
    const before = look();
    element.focus({ focusVisible: true });
    const after = look();
    return document.activeElement === element && before !== after;
  }, selector);
}

test("chips, cards and versions are named by what they show", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, E2E_ADMIN);
  const client = await apiPost<ClientDto>(page, "/clients", {
    name: CLIENT,
    timezone: "Asia/Riyadh",
    enabledPlatforms: ["INSTAGRAM"],
  });
  shared.clientId = client.id;
  await scheduleAtOnce(page, client.id);

  // A picture from a conversation (the mock draws it at once).
  await apiPost(page, "/conversations", {
    clientId: client.id,
    message: "Make a picture of an iced latte on a wooden table",
    intent: "image",
  });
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

  // One static post, approved, scheduled at once, then gone out as a test run.
  const { now } = await apiGet<{ now: string }>(page, "/e2e/clock");
  const day = (offset: number) =>
    new Date(Date.parse(now) + offset * DAY_MS).toISOString().slice(0, 10);
  const campaign = await apiPost<CampaignDto>(page, "/campaigns", {
    clientId: client.id,
    message: `Spring campaign for ${CLIENT}: 1 static on Instagram, ${day(2)} to ${day(8)}, push the iced latte`,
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
    .toEqual(["PENDING_APPROVAL"]);
  const rounds = await apiGet<ApprovalListResponse>(page, "/approvals", {
    campaignId: campaign.id,
  });
  for (const round of rounds.items) {
    await apiPost(page, `/approvals/${round.id}/decision`, { decision: "APPROVE" });
  }
  const jobs = async () =>
    (await apiGet<PostListResponse>(page, "/posts", { campaignId: campaign.id })).items.flatMap(
      (post) => post.publishing,
    );
  await expect
    .poll(async () => (await jobs()).map((entry) => entry.status), { timeout: 60_000 })
    .toEqual(["SCHEDULED"]);
  const scheduledFor = (await jobs())[0]!.scheduledFor!;
  const target = Date.parse(scheduledFor) + 60_000;
  const clock = Date.parse((await apiGet<{ now: string }>(page, "/e2e/clock")).now);
  await apiPost(page, "/e2e/clock", { advanceMs: Math.ceil(target - clock) });
  await apiPost(page, "/e2e/ticks/publish");
  await expect
    .poll(async () => (await jobs()).map((entry) => [entry.status, entry.dryRun]), {
      timeout: 45_000,
    })
    .toEqual([["PUBLISHED", true]]);
  // The month the post went out in, in the client's zone ("2026-11").
  shared.month = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
  }).format(new Date(scheduledFor));

  // The calendar's month grid, then the phone agenda: the test run's chip.
  await page.goto(`/calendar?client=${client.id}&month=${shared.month}`);
  const chip = page.locator('[data-state="not-posted"]').first();
  await expect(chip).toBeVisible();
  expect(await nameMismatches(page)).toEqual([]);
  await page.setViewportSize(PHONE);
  await expect(page.locator('[data-state="not-posted"]').first()).toBeVisible();
  expect(await nameMismatches(page)).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 720 });

  // EnmoLab: the post's card and the picture from the conversation, at both sizes.
  await page.goto(`/lab?client=${client.id}`);
  const picture = page.getByRole("button", { name: /^Open picture, version 1/ });
  await expect(picture).toBeVisible();
  expect(await nameMismatches(page)).toEqual([]);
  await page.setViewportSize(PHONE);
  await expect(picture).toBeVisible();
  expect(await nameMismatches(page)).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 720 });

  // The picture's versions in the drawer.
  await picture.click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("list", { name: "Versions" })).toBeVisible();
  expect(await nameMismatches(page)).toEqual([]);

  // The Studio's places: each named by exactly what it shows.
  const [post] = (await apiGet<PostListResponse>(page, "/posts", { campaignId: campaign.id }))
    .items;
  await page.goto(`/lab/studio/${post!.id}`);
  const places = page.getByRole("list", { name: "Places" });
  await expect(places.getByRole("button").first()).toBeVisible();
  expect(await nameMismatches(page)).toEqual([]);
});

test("Brief's starters and Results' date fields show the keyboard's focus", async ({ browser }) => {
  for (const viewport of [{ width: 1280, height: 720 }, PHONE]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    try {
      await signIn(page, E2E_ADMIN);
      await page.goto(`/brief?client=${shared.clientId!}`);
      const starters = page.getByRole("group", { name: "Ways to start" });
      for (const name of ["Make an image", "Plan a campaign", "Ask about this client"]) {
        const button = starters.getByRole("button", { name, exact: true });
        await expect(button).toBeVisible();
        await button.evaluate((node) => node.setAttribute("data-probe", "starter"));
        expect(await focusShows(page, '[data-probe="starter"]'), name).toBe(true);
        await button.evaluate((node) => node.removeAttribute("data-probe"));
      }

      // The composer turns its outline off: its box shows the focus instead.
      const composer = page.getByLabel(BRIEF_COMPOSER);
      await composer.evaluate((node) => node.setAttribute("data-probe", "composer"));
      expect(await focusShows(page, '[data-probe="composer"]'), "the composer").toBe(true);

      await page.goto(`/results?client=${shared.clientId!}`);
      const from = page.getByLabel("From");
      await expect(from).toBeVisible();
      await from.evaluate((node) => node.setAttribute("data-probe", "from"));
      expect(await focusShows(page, '[data-probe="from"]')).toBe(true);
      expect(await nameMismatches(page)).toEqual([]);
    } finally {
      await context.close();
    }
  }
});
