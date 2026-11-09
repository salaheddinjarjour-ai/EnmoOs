import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import type {
  CampaignDto,
  ClientDto,
  LearningListResponse,
  PostDto,
  PostListResponse,
} from "@enmo/shared";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { BRIEF_COMPOSER, scheduleAtOnce, signIn, toast } from "./helpers";

/*
 * Phase 6 exit, in the browser (DESIGN "Phase 6 — The loop", exit check (f)): content visibly
 * improves week over week, on the mock LLM, MockProvider, dry-run publishing and SyntheticMetrics
 * (hooks under 1.2s earn about 3× the engagement rate). A client in UTC runs five reels on
 * Instagram a week for three weeks. The ENMO_E2E hooks move the API clock: each week's campaign
 * is briefed on its Monday, published slot by slot through the week, and scored the next Monday
 * at 06:00 UTC (tick.metrics), when the Analyst reads it.
 *   - Week 1: a new brief's thread keeps up with the Manager even when its first read lands after
 *     the Manager has answered (the live-update race: the stream's cursor had moved past the
 *     Manager's turns, and a read in flight used to swallow them, leaving "Manager is thinking").
 *   - The Monday Analyst learns that hooks under 1.2s score about 3× the rest, and the Command
 *     Center's learnings feed shows it live, with its claimed and measured lift.
 *   - Week 2: the Strategist applies it, the feed marks it APPLIED in week 2's campaign, and "Run
 *     analysis now" (MANAGER+) hands the week to the Analyst.
 *   - Week 3: the learning stays applied once, never offered again; the weekly score line stays
 *     at least 1.2× week 1 against the baseline, and the growth tiles fill in.
 * This proves the loop closes on synthetic data; real improvement needs live accounts.
 *
 * The tests share one database and build on each other, so they run in order. The admin signs in
 * once (the API allows five sign-ins per email per minute, and earlier specs may have used some).
 * The API clock only moves forward, and in all by under SESSION_TTL_DAYS (30): at most 7 days to
 * the first Monday, then 21 days and 6 hours.
 */

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1536, height: 1200 } });

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const CLIENT = "Halwa House";
const POSTS_PER_WEEK = 5;
/** Strategy, then copy, shots and renders, the Adapter's cuts and QA for five reels. */
const PIPELINE_TIMEOUT = 150_000;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** SyntheticMetrics' learnable bias: hooks landing before this earn about 3× the engagement. */
const FAST_HOOK = /^Learning: Hooks landing under 1\.2s/;
const MIN_WEEKLY_GAIN = 1.2;

interface Week {
  /** The week's Monday (UTC, the client's zone). */
  monday: string;
  campaign?: CampaignDto;
}

const shared: { state?: StorageState; client?: ClientDto; weeks: Week[] } = { weeks: [] };

/* ─── API helpers (the signed-in admin's cookies travel with page.request) ──────────────────── */

async function apiGet<T>(page: Page, path: string, params?: Record<string, string>): Promise<T> {
  const response = await page.request.get(`${API_URL}/v1${path}`, { params });
  expect(response.ok(), `GET ${path} → ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}

async function apiPost<T>(page: Page, path: string, data: unknown = {}): Promise<T> {
  const response = await page.request.post(`${API_URL}/v1${path}`, {
    data,
    headers: { origin: WEB_URL },
  });
  expect(response.ok(), `POST ${path} → ${response.status()} ${await response.text()}`).toBe(true);
  return (await response.json()) as T;
}

async function clockNow(page: Page): Promise<number> {
  const { now } = await apiGet<{ now: string }>(page, "/e2e/clock");
  return Date.parse(now);
}

/** Moves the API clock (routes, the embedded worker, every tick) forward to `target`. */
async function advanceClockTo(page: Page, target: number): Promise<void> {
  const now = await clockNow(page);
  if (target > now) await apiPost(page, "/e2e/clock", { advanceMs: Math.ceil(target - now) });
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayStart = (isoDate: string) => Date.parse(`${isoDate}T00:00:00.000Z`);
const addDays = (isoDate: string, days: number) => isoDay(dayStart(isoDate) + days * DAY_MS);

/** The first Monday after `now`'s date (UTC). */
function nextMonday(now: number): string {
  const today = isoDay(now);
  const weekday = new Date(dayStart(today)).getUTCDay();
  return addDays(today, (8 - weekday) % 7 || 7);
}

async function campaignPosts(page: Page, campaignId: string): Promise<PostDto[]> {
  const { items } = await apiGet<PostListResponse>(page, "/posts", { campaignId });
  return [...items].sort((a, b) => a.ref.localeCompare(b.ref, "en", { numeric: true }));
}

async function waitForPosts(
  page: Page,
  campaignId: string,
  done: (post: PostDto) => boolean,
  timeout = PIPELINE_TIMEOUT,
): Promise<PostDto[]> {
  await expect
    .poll(
      async () => {
        const posts = await campaignPosts(page, campaignId);
        return posts.length === POSTS_PER_WEEK && posts.every(done);
      },
      { timeout, intervals: [1_000] },
    )
    .toBe(true);
  return campaignPosts(page, campaignId);
}

async function openAsAdmin(browser: {
  newContext(options: { storageState: StorageState }): Promise<BrowserContext>;
}): Promise<{ context: BrowserContext; page: Page }> {
  if (!shared.state || !shared.client) {
    throw new Error("An earlier test didn't leave a signed-in session and a client");
  }
  const context = await browser.newContext({ storageState: shared.state });
  return { context, page: await context.newPage() };
}

/* ─── One week of the loop ──────────────────────────────────────────────────────────────────── */

function briefFor(week: Week, index: number): string {
  const end = addDays(week.monday, 3);
  return `Week ${index + 1} campaign for ${CLIENT}: ${POSTS_PER_WEEK} reels on Instagram, ${week.monday} to ${end}, push the iced line`;
}

/** The brief, in the chat, and the thread it opens (the caller watches the Manager answer). */
async function sendBrief(page: Page, text: string): Promise<string> {
  await page.goto(`/brief?clientId=${encodeURIComponent(shared.client!.id)}`);
  const composer = page.getByLabel(BRIEF_COMPOSER);
  await composer.fill(text);
  await composer.press("Enter");
  await expect(page).toHaveURL(/\/brief\/[^/]+$/);
  return decodeURIComponent(page.url().split("/").at(-1)!);
}

/**
 * Plan approved in the thread, the five reels through the pipeline and approved together, then
 * each slot in turn: the clock moves to it and tick.publish sends what came due.
 */
async function produceAndPublish(page: Page, campaignId: string): Promise<void> {
  const plan = page.getByRole("region", { name: "Plan v1" });
  await expect(plan).toContainText("Awaiting approval", { timeout: PIPELINE_TIMEOUT });
  await plan.getByRole("button", { name: "Start making it" }).click();
  await expect(toast(page, "Plan approved")).toBeVisible();

  await waitForPosts(page, campaignId, (post) => post.status === "PENDING_APPROVAL");
  await page
    .getByRole("button", { name: `Approve all ${POSTS_PER_WEEK}` })
    .click({ timeout: 30_000 });
  await expect(toast(page, `${POSTS_PER_WEEK} posts approved`)).toBeVisible();
  const scheduled = await waitForPosts(page, campaignId, (post) => post.status === "SCHEDULED");

  const slots = [
    ...new Set(scheduled.flatMap((post) => post.publishing.map((entry) => entry.scheduledFor!))),
  ].sort();
  expect(slots.length).toBeGreaterThan(0);
  for (const slot of slots) {
    await advanceClockTo(page, Date.parse(slot));
    await apiPost(page, "/e2e/ticks/publish");
    await expect
      .poll(
        async () =>
          (await campaignPosts(page, campaignId))
            .flatMap((post) => post.publishing)
            .filter((entry) => entry.scheduledFor! <= slot)
            .every((entry) => entry.status === "PUBLISHED"),
        { timeout: 45_000 },
      )
      .toBe(true);
  }
  await waitForPosts(page, campaignId, (post) => post.status === "LIVE", 45_000);
}

/** The next Monday at 06:00 UTC: tick.metrics captures and scores the week's variants at 72h. */
async function scoreWeek(page: Page, week: Week): Promise<void> {
  await advanceClockTo(page, dayStart(addDays(week.monday, 7)) + 6 * HOUR_MS);
  await apiPost(page, "/e2e/ticks/metrics");
  await waitForPosts(page, week.campaign!.id, (post) => post.status === "SCORED", 60_000);
}

async function runWeek(page: Page, index: number): Promise<Week> {
  const week = shared.weeks[index]!;
  await advanceClockTo(page, dayStart(week.monday) + HOUR_MS);
  const campaignId = await sendBrief(page, briefFor(week, index));
  await produceAndPublish(page, campaignId);
  week.campaign = await apiGet<CampaignDto>(page, `/campaigns/${campaignId}`);
  return week;
}

/* ─── The Command Center ────────────────────────────────────────────────────────────────────── */

async function openClientTab(page: Page): Promise<Locator> {
  await page.goto("/command");
  await page.getByRole("tablist", { name: "Clients" }).getByRole("tab", { name: CLIENT }).click();
  const panel = page.getByRole("tabpanel", { name: CLIENT });
  await expect(panel.getByRole("region", { name: "Growth" })).toBeVisible();
  return panel;
}

function hookLearning(panel: Locator): Locator {
  return panel.getByRole("region", { name: "Learnings" }).getByRole("article", { name: FAST_HOOK });
}

/** The chart's data table: week → mean score, as the screen reader reads it. */
async function weeklyScores(panel: Locator): Promise<Map<string, number | null>> {
  const table = panel.getByRole("table", { name: "Weekly mean score against the baseline" });
  const rows = await table
    .locator("tbody tr")
    .evaluateAll((trs) =>
      trs.map((tr) => [...tr.children].map((cell) => cell.textContent?.trim() ?? "")),
    );
  return new Map(
    rows.map(([weekOf, score]) => [weekOf!, /^[\d.]+×$/.test(score!) ? parseFloat(score!) : null]),
  );
}

/* ─── The story ─────────────────────────────────────────────────────────────────────────────── */

test("week 1: a new brief's thread keeps up with the Manager when its first read lands late", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await signIn(page, E2E_ADMIN);
  shared.client = await apiPost<ClientDto>(page, "/clients", {
    name: CLIENT,
    timezone: "UTC",
    brandVoice: "Warm and precise. Sweet things, made slowly.",
    enabledPlatforms: ["INSTAGRAM"],
  });
  // This spec tests the Publisher's own scheduling: the time is scheduled at once.
  await scheduleAtOnce(page, shared.client.id);
  const first = nextMonday(await clockNow(page));
  shared.weeks = [0, 1, 2].map((offset) => ({ monday: addDays(first, offset * 7) }));
  const week = shared.weeks[0]!;
  await advanceClockTo(page, dayStart(week.monday) + HOUR_MS);

  // The thread's first read is answered at once (before the Manager has said anything) but only
  // reaches the page once the plan is proposed: by then the stream has switched to the thread
  // with a cursor past the Manager's turns, which arrived while that read was in flight.
  let releaseFirstRead!: () => void;
  const firstReadHeld = new Promise<void>((resolve) => (releaseFirstRead = resolve));
  let reads = 0;
  await page.route(/\/v1\/threads\/[^/?]+\/messages(?:\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET" || reads++ > 0) return route.fallback();
    const response = await route.fetch();
    await firstReadHeld;
    await route.fulfill({ response }).catch(() => undefined);
  });

  const campaignId = await sendBrief(page, briefFor(week, 0));
  await expect
    .poll(
      async () =>
        (await apiGet<CampaignDto>(page, `/campaigns/${campaignId}`)).latestGraph?.status ?? null,
      { timeout: PIPELINE_TIMEOUT },
    )
    .toBe("PROPOSED");
  // Long enough for the plan's own events to have reached the page while the read was held.
  await page.waitForTimeout(1_500);
  releaseFirstRead();

  // No reload: the locked brief and the plan both show, and nobody is left "thinking".
  const brief = page.getByRole("region", { name: "Brief", exact: true });
  await expect(brief).toContainText(`${POSTS_PER_WEEK} posts`);
  const plan = page.getByRole("region", { name: "Plan v1" });
  await expect(plan).toContainText("Awaiting approval");
  await expect(page.getByText(/Manager is (thinking|drafting the plan)/)).toHaveCount(0);
  // …because the thread was read again once the stream was on its channel.
  await expect.poll(() => reads).toBeGreaterThanOrEqual(2);
  await page.unroute(/\/v1\/threads\/[^/?]+\/messages(?:\?.*)?$/);

  await produceAndPublish(page, campaignId);
  week.campaign = await apiGet<CampaignDto>(page, `/campaigns/${campaignId}`);
  const posts = await campaignPosts(page, campaignId);
  for (const post of posts) {
    expect(post.liveAt! >= `${week.monday}T00:00:00.000Z`).toBe(true);
    expect(post.liveAt! < `${addDays(week.monday, 7)}T00:00:00.000Z`).toBe(true);
  }

  shared.state = await page.context().storageState();
});

test("the Monday Analyst learns the hook timing, and the Command Center shows it live", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const { context, page } = await openAsAdmin(browser);
  try {
    const week = shared.weeks[0]!;
    await scoreWeek(page, week);

    const panel = await openClientTab(page);
    const feed = panel.getByRole("region", { name: "Learnings" });
    await expect(feed).toContainText("No learnings yet");
    // Week 1 is on the chart: scored, against the baseline.
    await expect.poll(async () => (await weeklyScores(panel)).get(week.monday)).toBeGreaterThan(0);

    // Monday 06:00 UTC: the Analyst reads the week. learning.created lands on the open page.
    await apiPost(page, "/e2e/ticks/analyst");
    const learning = hookLearning(panel);
    await expect(learning).toBeVisible({ timeout: 60_000 });
    await expect(learning.getByText("New", { exact: true })).toBeVisible();
    await expect(learning).toContainText("Hook timing under 1.2 s");
    await expect(learning).toContainText(`Week of`);
    await expect(learning).toContainText("Not applied yet");
    const text = (await learning.textContent()) ?? "";
    const claimed = parseFloat(/Claimed\s*([\d.]+)×/.exec(text)?.[1] ?? "0");
    const measured = parseFloat(/Measured\s*([\d.]+)×/.exec(text)?.[1] ?? "0");
    expect(measured).toBeGreaterThan(1.5);
    expect(claimed).toBeGreaterThan(1.5);

    const { items } = await apiGet<LearningListResponse>(page, "/dashboard/learnings", {
      clientId: shared.client!.id,
    });
    const hook = items.find((item) => item.metric === "hook_sec" && item.direction === "lower");
    expect(hook).toMatchObject({ threshold: 1.2, applied: false, weekOf: week.monday });
  } finally {
    await context.close();
  }
});

test("week 2: the Strategist applies the learning, and the feed shows where", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const { context, page } = await openAsAdmin(browser);
  try {
    const week = await runWeek(page, 1);
    await scoreWeek(page, week);

    const panel = await openClientTab(page);
    const learning = hookLearning(panel);
    await expect(learning).toContainText("Applied");
    await expect(learning.getByRole("link", { name: week.campaign!.name })).toHaveAttribute(
      "href",
      `/brief/${week.campaign!.id}`,
    );

    // MANAGER+ can run the Analyst now for this client; it reads the week that just ended.
    await panel.getByRole("button", { name: "Run analysis now" }).click();
    await expect(
      toast(page, /^(The Analyst is reading|Analysis written for) the week of/),
    ).toBeVisible();

    const scores = await weeklyScores(panel);
    const [first, second] = shared.weeks.map((entry) => scores.get(entry.monday) ?? null);
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(second!).toBeGreaterThanOrEqual(MIN_WEEKLY_GAIN * first!);
  } finally {
    await context.close();
  }
});

test("week 3: the learning stays applied once, and the score line stays up", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const { context, page } = await openAsAdmin(browser);
  try {
    const week = await runWeek(page, 2);
    await scoreWeek(page, week);
    await apiPost(page, "/e2e/ticks/analyst");

    const panel = await openClientTab(page);
    // One hook-timing learning in all: applied in week 2's campaign, never offered again.
    const learning = hookLearning(panel);
    await expect(learning).toHaveCount(1);
    await expect(
      learning.getByRole("link", { name: shared.weeks[1]!.campaign!.name }),
    ).toBeVisible();
    const { items } = await apiGet<LearningListResponse>(page, "/dashboard/learnings", {
      clientId: shared.client!.id,
    });
    const hooks = items.filter((item) => item.metric === "hook_sec" && item.direction === "lower");
    expect(hooks).toHaveLength(1);
    expect(hooks[0]).toMatchObject({
      applied: true,
      appliedInCampaignId: shared.weeks[1]!.campaign!.id,
    });

    // The weekly mean score against the baseline, from the chart's own table: both weeks after
    // the learning score at least 1.2× week 1.
    const scores = await weeklyScores(panel);
    const [first, second, third] = shared.weeks.map((entry) => scores.get(entry.monday) ?? null);
    expect([first, second, third].every((score) => score !== null)).toBe(true);
    expect(second!).toBeGreaterThanOrEqual(MIN_WEEKLY_GAIN * first!);
    expect(third!).toBeGreaterThanOrEqual(MIN_WEEKLY_GAIN * first!);
    await expect(
      panel.getByRole("img", { name: /^Weekly mean score against the account baseline/ }),
    ).toHaveAccessibleName(/rose \d+% over 3 scored weeks/);

    // The North Star tiles: both medians measured, every post passed first time, hours saved
    // labelled an estimate.
    const growth = panel.getByRole("region", { name: "Growth" });
    await expect(growth.getByRole("group", { name: "Brief → Live" })).not.toContainText("—");
    await expect(growth.getByRole("group", { name: "Brief → Ready" })).not.toContainText("—");
    await expect(growth.getByRole("group", { name: "Approval pass rate" })).toContainText("100%");
    const hours = growth.getByRole("group", { name: "Hours saved" });
    await expect(hours).toContainText("Estimate");
    await expect(hours).toContainText("Reel");

    // The board: every post of the three weeks is scored.
    await panel.getByRole("button", { name: "Show board" }).click();
    const scored = panel.getByRole("region", { name: "Scored column" });
    await expect(scored.getByRole("article")).toHaveCount(3 * POSTS_PER_WEEK);
  } finally {
    await context.close();
  }
});

test("the alerts panel points at the fix, and only MANAGER+ may run the Analyst", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { context, page } = await openAsAdmin(browser);
  try {
    const clientId = shared.client!.id;
    // A pasted Instagram token that runs out in three days: an open alert until it is reconnected.
    await apiPost(page, `/clients/${clientId}/social-accounts`, {
      platform: "INSTAGRAM",
      externalId: "17841400000000606",
      handle: "halwa.house",
      accessToken: "e2e-phase6-expiring-page-token",
      tokenExpiresAt: new Date((await clockNow(page)) + 3 * DAY_MS).toISOString(),
    });
    const panel = await openClientTab(page);
    const alert = panel
      .getByRole("region", { name: "Alerts" })
      .getByRole("listitem")
      .filter({ hasText: "Instagram account halwa.house: its token expires in 3 days" });
    await expect(alert).toBeVisible();
    await alert.getByRole("link", { name: "Open client" }).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${clientId}\\?tab=accounts$`));
    await expect(page.getByRole("tabpanel", { name: "Accounts" })).toContainText("halwa.house");

    // A MANAGER sees "Run analysis now" beside the learnings; an EDITOR reads them without it.
    for (const role of ["MANAGER", "EDITOR"] as const) {
      const person = `${role.toLowerCase()}.phase6@enmo.test`;
      const { token } = await apiPost<{ token: string }>(page, "/invites", {
        email: person,
        role,
      });
      const invited = await browser.newContext();
      try {
        const accepted = await invited.request.post(`${API_URL}/v1/invites/${token}/accept`, {
          data: { name: `Phase six ${role.toLowerCase()}`, password: "enmo-phase6-pass-123" },
          headers: { origin: WEB_URL },
        });
        expect(accepted.ok(), await accepted.text()).toBe(true);
        // A new account is met by the first sign-in prompt (first-time.spec.ts); this test is
        // about the Overview, so the prompt is answered the way "not now" answers it.
        const welcomed = await invited.request.post(`${API_URL}/v1/auth/welcomed`, {
          headers: { origin: WEB_URL },
        });
        expect(welcomed.ok(), await welcomed.text()).toBe(true);
        const other = await invited.newPage();
        const theirPanel = await openClientTab(other);
        await expect(hookLearning(theirPanel)).toBeVisible();
        const run = theirPanel.getByRole("button", { name: "Run analysis now" });
        if (role === "MANAGER") await expect(run).toBeVisible();
        else await expect(run).toHaveCount(0);
      } finally {
        await invited.close();
      }
    }
  } finally {
    await context.close();
  }
});
