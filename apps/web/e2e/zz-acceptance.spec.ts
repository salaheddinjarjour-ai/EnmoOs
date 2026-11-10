import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import nodePath from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type {
  ApprovalListResponse,
  CampaignDto,
  ClientDto,
  PostListResponse,
  SchedulePlanResponse,
  StartConversationResponse,
} from "@enmo/shared";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { signIn } from "./helpers";

/*
 * Whole-product acceptance (full experience plan, milestone 8). The 29 screens of the approved
 * gallery (artifacts/ui-ux-audit-2026-11-03/v2), each reached in the app on what it needs, at
 * desktop (1440×900) and phone (390×844) size: on every one, no serious or critical problem by
 * the automated accessibility check (axe, WCAG 2.1 A and AA), nothing scrolls sideways, and every
 * control the keyboard reaches shows that it has the focus, with nothing holding it. Two gallery
 * screens are one page here: "Add sources" and "Review profile" are the client's setup page.
 *
 * What the screens need is made the way the team would make it, through the API: a client with a
 * campaign of five videos planned, approved and made by the test pipeline; a quick conversation
 * with a picture; one post's time suggested, approved, gone out as a test run and measured; an
 * idea in Brainstorm; three logo ideas; a client still in setup; and a client named and written
 * about in Arabic, whose words have to read right to left wherever they show.
 *
 * With ACCEPTANCE_DIR set, every screen is also photographed there in the light and the dark
 * appearance (`<size>-<gallery id>.png`, `dark-<size>-<gallery id>.png`), the load times and the
 * JavaScript each main screen sends go to performance.json, and what each check found to
 * problems-<check>.txt, for looking at next to the gallery.
 */

const DIR = process.env.ACCEPTANCE_DIR;
const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
] as const;
type Size = (typeof SIZES)[number];
type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const CLIENT = "Harbour Coffee";
const SETUP_CLIENT = "Harbour Bakery";
// Long enough to be shortened in a card, a list row or the client bar.
const ARABIC_CLIENT = "مقهى الميناء للقهوة المختصة والمشروبات الباردة على شاطئ البحر";
const ARABIC_VOICE = "هادئ ودافئ وبسيط. القهوة بلا تكلّف.";
const ARABIC_IDEA = "سلسلة قصيرة عن طلبات الزبائن الدائمين من المشروبات الباردة";
const TIMEZONE = "Asia/Riyadh";
const VIDEOS = 5;
const PLAN_TIMEOUT = 60_000;
const PIPELINE_TIMEOUT = 300_000;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

interface Seed {
  state: StorageState;
  clientId: string;
  campaignId: string;
  /** A video post the test pipeline made: its studio, and its drawer in EnmoLab. */
  videoPostId: string;
  /** The quick conversation with a finished picture. */
  threadPath: string;
  setupId: string;
  arabicId: string;
  /** The month (YYYY-MM) the measured test run went out in, in the client's zone. */
  month: string;
}

// The tests run in order (one worker); each later one needs the first's seed, and still runs when
// another later one fails, so one run says everything that is wrong. A failed test's worker is
// replaced, and memory with it: the seed is kept in a file too, in this checkout's own test
// output (it holds a signed-in session), never in a folder another checkout's run could read.
const SEED_FILE = nodePath.join(process.cwd(), "test-results", "acceptance-seed.json");
let seed: Seed | undefined;

interface Screen {
  /** The gallery's id for it (concepts.js). */
  id: string;
  path: (seed: Seed) => string;
  /** What a person does on it first (opening a drawer, choosing a filter), once it has loaded. */
  act?: (page: Page) => Promise<void>;
  /** What shows once the screen has what it needs; the page's main heading by default. */
  ready?: (page: Page) => Locator;
  signedOut?: boolean;
}

const mainHeading = (page: Page) => page.getByRole("heading", { level: 1 }).first();
const deliverables = (page: Page) =>
  page.getByRole("list", { name: "Deliverables" }).getByRole("article");

const SCREENS: readonly Screen[] = [
  { id: "login", path: () => "/login", signedOut: true },
  { id: "onboarding", path: () => "/clients/new" },
  // "Add sources" and "Review profile" in the gallery: one setup page, sources then the proposal.
  { id: "sources", path: (s) => `/clients/${s.setupId}/setup` },
  { id: "home", path: () => "/home" },
  { id: "clients", path: () => "/clients" },
  { id: "client", path: (s) => `/clients/${s.clientId}` },
  { id: "brief", path: (s) => `/brief?client=${s.clientId}` },
  {
    id: "image_chat",
    path: (s) => s.threadPath,
    ready: (page) => page.getByRole("img", { name: "Picture, version 1" }).first(),
  },
  {
    // The conversation's picture, opened in EnmoLab: its versions, and a change asked in place.
    id: "image_edit",
    path: (s) => `/lab?client=${s.clientId}`,
    act: (page) => page.getByRole("button", { name: "Open picture, version 1" }).first().click(),
    ready: (page) => page.getByRole("dialog").first(),
  },
  { id: "campaign", path: (s) => `/brief/${s.campaignId}` },
  { id: "plan", path: (s) => `/brief/${s.campaignId}?view=plan` },
  { id: "agents", path: (s) => `/brief/${s.campaignId}?view=agents` },
  { id: "agent_live", path: (s) => `/brief/${s.campaignId}?view=activity` },
  { id: "lab", path: (s) => `/lab?client=${s.clientId}` },
  {
    id: "campaign_lab",
    path: (s) => `/lab?client=${s.clientId}&tab=deliverables`,
    act: (page) =>
      page.getByRole("group", { name: "Kind" }).getByRole("button", { name: "Videos" }).click(),
    ready: (page) => deliverables(page).first(),
  },
  // A video's Studio as it opens: watch it, its versions, ask for a change. Then its editor.
  { id: "video_review", path: (s) => `/lab/studio/${s.videoPostId}` },
  {
    id: "studio",
    path: (s) => `/lab/studio/${s.videoPostId}`,
    act: (page) => page.getByRole("tab", { name: "Edit", exact: true }).click(),
    ready: (page) => page.getByRole("region", { name: "Timeline" }),
  },
  { id: "approvals", path: (s) => `/approvals?client=${s.clientId}` },
  { id: "publish_plan", path: (s) => `/calendar/plan?client=${s.clientId}` },
  { id: "calendar", path: (s) => `/calendar?client=${s.clientId}&month=${s.month}` },
  { id: "results", path: (s) => `/results?client=${s.clientId}&campaign=${s.campaignId}` },
  { id: "learning", path: (s) => `/results/insights?client=${s.clientId}` },
  { id: "command", path: () => "/command" },
  { id: "brainstorm", path: (s) => `/brainstorm?client=${s.clientId}` },
  { id: "logo", path: (s) => `/logo?client=${s.clientId}` },
  { id: "team", path: () => "/team" },
  { id: "developer", path: () => "/developer" },
  { id: "admin", path: () => "/admin/users" },
  // Not in the gallery (the partner's board came later), but part of the product all the same.
  { id: "tasks", path: () => "/tasks" },
];

/** Screens that show the Arabic client's own words. */
const ARABIC_SCREENS: readonly Screen[] = [
  { id: "clients", path: () => "/clients" },
  { id: "client", path: (s) => `/clients/${s.arabicId}` },
  { id: "home", path: () => "/home" },
  { id: "brief", path: (s) => `/brief?client=${s.arabicId}` },
  { id: "brainstorm", path: (s) => `/brainstorm?client=${s.arabicId}` },
];

/** The main screens whose load is measured, and the budget each must stay inside. */
const MEASURED = [
  "home",
  "brief",
  "lab",
  "calendar",
  "results",
  "clients",
  "approvals",
  "campaign",
];
const READY_BUDGET_MS = 3_000;
const SCRIPT_BUDGET_KB = 900;

test("the team makes what the screens need", async ({ page }) => {
  test.setTimeout(PLAN_TIMEOUT + PIPELINE_TIMEOUT + 240_000);
  rmSync(SEED_FILE, { force: true });
  await signIn(page, E2E_ADMIN);
  const client = await apiPost<ClientDto>(page, "/clients", {
    name: CLIENT,
    timezone: TIMEZONE,
    brandVoice: "Calm, warm and plain. Coffee without the fuss.",
    enabledPlatforms: ["INSTAGRAM"],
  });

  // A campaign of five videos, said in full, so no question comes back: planned, approved, made.
  const now = await clockNow(page);
  const start = isoDay(now + 2 * DAY_MS);
  const end = isoDay(now + 9 * DAY_MS);
  const campaign = await apiPost<CampaignDto>(page, "/campaigns", {
    clientId: client.id,
    message: `Summer campaign for ${CLIENT}: ${VIDEOS} short videos on Instagram, ${start} to ${end}, about the cold drinks`,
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
  await apiPost(page, `/task-graphs/${graphId}/approve`);
  await expect
    .poll(
      async () =>
        (await apiGet<PostListResponse>(page, "/posts", { campaignId: campaign.id })).items.filter(
          (post) => post.status === "PENDING_APPROVAL",
        ).length,
      { timeout: PIPELINE_TIMEOUT, intervals: [2_000] },
    )
    .toBe(VIDEOS);
  const posts = (await apiGet<PostListResponse>(page, "/posts", { campaignId: campaign.id })).items;
  const videoPostId = posts[1]!.id;

  // One post approved: its time is suggested, approved, goes out as a test run and is measured.
  // The other four wait for approval.
  const rounds = await apiGet<ApprovalListResponse>(page, "/approvals", {
    campaignId: campaign.id,
  });
  const first = rounds.items.find((round) => round.postId === posts[0]!.id)!;
  await apiPost(page, `/approvals/${first.id}/decision`, { decision: "APPROVE" });
  let waiting: SchedulePlanResponse["waiting"] = [];
  await expect
    .poll(
      async () => {
        waiting = (
          await apiGet<SchedulePlanResponse>(page, "/schedule-proposals", { clientId: client.id })
        ).waiting;
        return waiting.length;
      },
      { timeout: 90_000 },
    )
    .toBe(1);
  await apiPost(page, "/schedule-proposals/approve", { ids: [waiting[0]!.id] });
  const slot = Date.parse(waiting[0]!.slotStart);
  await advanceClockTo(page, slot + 60_000);
  await apiPost(page, "/e2e/ticks/publish");
  await expect
    .poll(
      async () =>
        (await apiGet<PostListResponse>(page, "/posts", { campaignId: campaign.id })).items
          .flatMap((post) => post.publishing)
          .some((entry) => entry.status === "PUBLISHED"),
      { timeout: 45_000 },
    )
    .toBe(true);
  await advanceClockTo(page, slot + 73 * HOUR_MS);
  await apiPost(page, "/e2e/ticks/metrics");

  // A quick conversation with a finished picture.
  const started = await apiPost<StartConversationResponse>(page, "/conversations", {
    clientId: client.id,
    message: "Make a picture of an iced coffee on a wooden table by the window",
  });
  const threadPath = `/brief/c/${started.conversation!.threadId}`;
  await page.goto(threadPath);
  const picture = page.getByRole("img", { name: "Picture, version 1" }).first();
  await expect(picture).toBeVisible({ timeout: 120_000 });

  // An idea, three logo ideas, a client in setup, and a client in Arabic.
  await apiPost(page, "/brainstorm", {
    clientId: client.id,
    kind: "NOTE",
    title: "Regulars' orders",
    text: "A short series about how regulars order their cold drinks.",
  });
  await apiPost(page, "/logos", { businessName: CLIENT, about: "A small coffee bar by the sea" });
  const setup = await apiPost<ClientDto>(page, "/clients", {
    name: SETUP_CLIENT,
    website: "https://qahwa.example/",
    guidedSetup: true,
  });
  const arabic = await apiPost<ClientDto>(page, "/clients", {
    name: ARABIC_CLIENT,
    timezone: TIMEZONE,
    brandVoice: ARABIC_VOICE,
  });
  await apiPost(page, "/brainstorm", { clientId: arabic.id, kind: "NOTE", text: ARABIC_IDEA });

  const month = localDay(slot, TIMEZONE).slice(0, 7);
  seed = {
    state: await page.context().storageState(),
    clientId: client.id,
    campaignId: campaign.id,
    videoPostId,
    threadPath,
    setupId: setup.id,
    arabicId: arabic.id,
    month,
  };
  writeFileSync(SEED_FILE, JSON.stringify(seed));
});

for (const size of SIZES) {
  test(`every gallery screen at ${size.name} size reads right, fits, and works by keyboard`, async ({
    browser,
  }) => {
    test.setTimeout(SCREENS.length * 60_000);
    const found: string[] = [];
    for (const screen of SCREENS) {
      const where = `${size.name} ${screen.id}`;
      const { context, page } = await open(browser, size, screen.signedOut ?? false);
      try {
        await reach(page, screen);
        found.push(...(await axeProblems(page, where)));
        const wide = await sideways(page);
        if (wide > 1) found.push(`${where}: scrolls sideways by ${wide}px`);
        if (DIR) await shoot(page, `${size.name}-${screen.id}`);
        found.push(...(await keyboardProblems(page, where)));
      } catch (error) {
        found.push(`${where}: didn't open (${firstLine(error)})`);
      } finally {
        await context.close();
      }
      // The dark appearance: its contrast is checked too, not only looked at.
      const dark = await open(browser, size, screen.signedOut ?? false, true);
      try {
        await reach(dark.page, screen);
        found.push(...(await axeProblems(dark.page, `${where} (dark)`, ["color-contrast"])));
        if (DIR) await shoot(dark.page, `dark-${size.name}-${screen.id}`);
      } catch {
        // The light pass already says why it didn't open.
      } finally {
        await dark.context.close();
      }
    }
    record(`screens-${size.name}`, found);
    expect(found, found.join("\n")).toEqual([]);
  });
}

test("words written in Arabic read right to left, whole, wherever they show", async ({
  browser,
}) => {
  test.setTimeout(ARABIC_SCREENS.length * SIZES.length * 45_000);
  const found: string[] = [];
  for (const size of SIZES) {
    for (const screen of ARABIC_SCREENS) {
      const where = `${size.name} ${screen.id} (Arabic)`;
      const { context, page } = await open(browser, size);
      try {
        await reach(page, screen);
        for (const text of [ARABIC_CLIENT, ARABIC_IDEA]) {
          const shown = page.getByText(text, { exact: false });
          const count = await shown.count();
          for (let index = 0; index < count; index += 1) {
            const element = shown.nth(index);
            if (!(await element.isVisible())) continue;
            const read = await element.evaluate((node) => {
              const style = getComputedStyle(node);
              const box = node.getBoundingClientRect();
              // Whether text is cut is the box that holds the line's business: the first one up
              // that isn't inline (an inline element has no width of its own to overflow).
              let block: Element | null = node;
              while (block && getComputedStyle(block).display.startsWith("inline")) {
                block = block.parentElement;
              }
              const holder = block ? getComputedStyle(block) : style;
              const holderBox = block?.getBoundingClientRect();
              const overflows = block ? block.scrollWidth > block.clientWidth + 1 : false;
              const marked =
                holder.textOverflow === "ellipsis" ||
                holder.getPropertyValue("-webkit-line-clamp") !== "none";
              // Text only a screen reader gets isn't read by eye: a box of a pixel or so, or one
              // clipped away (an sr-only label), around it or holding it.
              const hiddenBy = (shape: CSSStyleDeclaration, rect: DOMRect | undefined) =>
                !rect ||
                rect.width < 4 ||
                rect.height < 4 ||
                shape.clip === "rect(0px, 0px, 0px, 0px)" ||
                shape.clipPath === "inset(50%)";
              return {
                shown: !hiddenBy(style, box) && !hiddenBy(holder, holderBox),
                direction: style.direction,
                // Cut with no sign of it.
                clipped: overflows && !marked,
                // Cut with an ellipsis, but at its beginning: the box runs left to right, so it
                // keeps the left of the line, which is where Arabic ends.
                losesStart: overflows && marked && holder.direction !== "rtl",
              };
            });
            if (!read.shown) continue;
            if (read.direction !== "rtl") {
              found.push(`${where}: "${text.slice(0, 20)}…" reads left to right`);
            }
            if (read.clipped) found.push(`${where}: "${text.slice(0, 20)}…" is cut off`);
            if (read.losesStart) {
              found.push(`${where}: "${text.slice(0, 20)}…" is shortened from its beginning`);
            }
          }
        }
        if (DIR) await shoot(page, `arabic-${size.name}-${screen.id}`);
      } catch (error) {
        found.push(`${where}: didn't open (${firstLine(error)})`);
      } finally {
        await context.close();
      }
    }
  }
  record("arabic", found);
  expect(found, found.join("\n")).toEqual([]);
});

test("a screen whose data can't load says so and offers to try again", async ({ browser }) => {
  test.setTimeout(10 * 45_000);
  const failing = ["home", "clients", "lab", "calendar", "results", "approvals", "brainstorm"];
  const found: string[] = [];
  for (const id of failing) {
    const screen = SCREENS.find((entry) => entry.id === id)!;
    const { context, page } = await open(browser, SIZES[0]);
    try {
      // Everything the screen reads fails, except who is signed in.
      await page.route(`${API_URL}/v1/**`, (route) =>
        route.request().method() === "GET" && !route.request().url().includes("/v1/auth/")
          ? route.fulfill({
              status: 500,
              contentType: "application/json",
              body: JSON.stringify({ error: { code: "INTERNAL", message: "Test failure" } }),
            })
          : route.continue(),
      );
      await page.goto(screen.path(seed!));
      // The screen's own content says so, not a panel of the frame around it.
      const retry = page
        .getByRole("main")
        .getByRole("button", { name: /try again/i })
        .first();
      await expect(retry).toBeVisible({ timeout: 20_000 });
      if (DIR) await shoot(page, `error-${id}`);
    } catch (error) {
      found.push(`${id}: no "Try again" when its data fails (${firstLine(error)})`);
    } finally {
      await context.close();
    }
  }
  record("states", found);
  expect(found, found.join("\n")).toEqual([]);
});

test("the main screens' load times and JavaScript are measured", async ({ browser }) => {
  test.setTimeout(MEASURED.length * 45_000);
  const rows: Record<string, unknown>[] = [];
  for (const id of MEASURED) {
    const screen = SCREENS.find((entry) => entry.id === id)!;
    const { context, page } = await open(browser, SIZES[0]);
    try {
      // Once to warm the server's compiled page, then the measured visit in a fresh page: from the
      // address to the screen's main heading on screen (the browser keeps what it cached).
      await reach(page, screen);
      const measured = await context.newPage();
      const started = Date.now();
      await reach(measured, screen, false);
      const readyMs = Date.now() - started;
      const timing = await measured.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
        const scripts = performance
          .getEntriesByType("resource")
          .filter(
            (entry) => (entry as PerformanceResourceTiming).initiatorType === "script",
          ) as PerformanceResourceTiming[];
        return {
          ttfbMs: Math.round(nav.responseStart - nav.requestStart),
          domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd),
          loadMs: Math.round(nav.loadEventEnd),
          scripts: scripts.length,
          // As sent (compressed when the server compresses) and as the browser runs it.
          scriptKb: Math.round(
            scripts.reduce((sum, entry) => sum + (entry.encodedBodySize || 0), 0) / 1024,
          ),
          scriptKbUnpacked: Math.round(
            scripts.reduce((sum, entry) => sum + (entry.decodedBodySize || 0), 0) / 1024,
          ),
        };
      });
      rows.push({ screen: id, readyMs, ...timing });
    } finally {
      await context.close();
    }
  }
  if (DIR) {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(`${DIR}/performance.json`, `${JSON.stringify(rows, null, 2)}\n`);
  }
  test.info().annotations.push({ type: "performance", description: JSON.stringify(rows) });
  // A budget well above what the screens measured when it was set (milestone 8), so it trips on
  // a real regression, not on a slow moment.
  const found = rows.flatMap((row) => [
    ...(Number(row.readyMs) > READY_BUDGET_MS
      ? [
          `${String(row.screen)}: ${String(row.readyMs)} ms to its heading (budget ${READY_BUDGET_MS})`,
        ]
      : []),
    ...(Number(row.scriptKb) > SCRIPT_BUDGET_KB
      ? [
          `${String(row.screen)}: ${String(row.scriptKb)} KB of JavaScript (budget ${SCRIPT_BUDGET_KB})`,
        ]
      : []),
  ]);
  record("performance", found);
  expect(rows).toHaveLength(MEASURED.length);
  expect(found, found.join("\n")).toEqual([]);
});

test("a dialog gives the focus back to what opened it", async ({ browser }) => {
  test.setTimeout(120_000);
  const found: string[] = [];
  const { context, page } = await open(browser, SIZES[0]);
  try {
    // Opened by keyboard, closed with Escape: the client's archive question (nothing archived),
    // a post's dialog on the calendar, and a picture's drawer in EnmoLab.
    const openers: { screen: string; opener: Locator }[] = [
      { screen: "client", opener: page.getByRole("button", { name: "Archive client" }) },
      {
        screen: "calendar",
        opener: page
          .getByRole("list")
          .getByRole("button", { name: new RegExp(CLIENT) })
          .first(),
      },
      {
        screen: "lab",
        opener: page.getByRole("button", { name: /^Open picture, version 1/ }).first(),
      },
    ];
    for (const { screen: id, opener } of openers) {
      try {
        await reach(
          page,
          SCREENS.find((entry) => entry.id === id)!,
        );
        await opener.focus();
        await page.keyboard.press("Enter");
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(opener).toBeFocused();
      } catch (error) {
        found.push(
          `${id}: the focus doesn't come back to what opened its dialog (${firstLine(error)})`,
        );
      }
    }
  } finally {
    await context.close();
    // The last test: the seed (a signed-in session) isn't left in the test output.
    rmSync(SEED_FILE, { force: true });
  }
  record("dialogs", found);
  expect(found, found.join("\n")).toEqual([]);
});

/** What a check found, kept in ACCEPTANCE_DIR as problems-<check>.txt ("none" when nothing). */
function record(check: string, found: readonly string[]): void {
  if (!DIR) return;
  mkdirSync(DIR, { recursive: true });
  writeFileSync(`${DIR}/problems-${check}.txt`, found.length ? `${found.join("\n")}\n` : "none\n");
}

/** A page of the size, signed in (or not), in the light or the dark appearance. */
async function open(browser: Browser, size: Size, signedOut = false, dark = false) {
  if (!seed && existsSync(SEED_FILE)) {
    seed = JSON.parse(readFileSync(SEED_FILE, "utf8")) as Seed;
  }
  if (!seed) throw new Error("The first test didn't make what the screens need");
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    ...(signedOut ? {} : { storageState: seed.state }),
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

/**
 * Opens the screen past a first sign-in prompt, does what a person does there first, and waits
 * for what it shows when ready.
 */
async function reach(page: Page, screen: Screen, settle = true): Promise<void> {
  await page.goto(screen.path(seed!));
  const loaded = (screen.act ? mainHeading : (screen.ready ?? mainHeading))(page);
  const notNow = page.getByRole("button", { name: "Not now" });
  await expect(loaded.or(notNow).first()).toBeVisible({ timeout: 30_000 });
  if (await notNow.isVisible()) {
    await notNow.click();
    await expect(loaded).toBeVisible({ timeout: 30_000 });
  }
  if (screen.act) {
    await screen.act(page);
    await expect((screen.ready ?? mainHeading)(page)).toBeVisible({ timeout: 30_000 });
  }
  // A signed-in page keeps its live-updates stream open, so the network never goes quiet for
  // long: a short wait for the rest to settle, no more (and none when the time is measured).
  if (settle) {
    await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => undefined);
  }
}

/** axe's serious and critical findings: WCAG 2.1 A and AA, or only the rules named. */
async function axeProblems(page: Page, where: string, rules?: string[]): Promise<string[]> {
  // OpenDesign's own workspace is its page, not ENMO's.
  const builder = new AxeBuilder({ page }).exclude("iframe");
  const result = await (
    rules
      ? builder.withRules(rules)
      : builder.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
  ).analyze();
  return result.violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map(
      (violation) =>
        `${where}: ${violation.id} (${violation.impact}, ${violation.nodes.length}×) ${violation.help}: ${violation.nodes
          .slice(0, 3)
          .map((node) => node.target.join(" "))
          .join(" | ")}`,
    );
}

/**
 * Walks the screen's own controls by keyboard: Tab past the frame around it (the top bar, the
 * client bar) into its main content, then through up to `presses` controls there. Each must look
 * different focused than not (an outline, a ring, a border or a background, on it or on the box
 * around it), be on the screen, and pass the focus on: the same control again and again, or two
 * taking turns, hold it. Each control is blurred and focused again to read its resting look, so
 * one that acts on blur (saves, closes a popover) does; the screens checked have none that matter.
 */
async function keyboardProblems(page: Page, where: string, presses = 20): Promise<string[]> {
  const found: string[] = [];
  // Without transitions, a style read right after the focus moves is the style it settles on.
  await page.addStyleTag({
    content: "*, *::before, *::after { transition: none !important; animation: none !important; }",
  });
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
  });
  let inMain = false;
  for (let index = 0; index < 40 && !inMain; index += 1) {
    await page.keyboard.press("Tab");
    inMain = await page.evaluate(() => Boolean(document.activeElement?.closest("main")));
  }
  if (!inMain) return [`${where}: the keyboard never reaches the screen's own content`];
  const trail: string[] = [];
  for (let index = 0; index < presses; index += 1) {
    if (index > 0) await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null;
      if (!element || element === document.body) return null;
      if (element.tagName === "IFRAME" || !element.closest("main")) return { done: true } as const;
      const look = (node: Element | null): string => {
        if (!node) return "";
        const style = getComputedStyle(node);
        // An outline counts only when it is drawn: under outline-none its colour still changes.
        const outline =
          style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0
            ? `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`
            : "none";
        return [outline, style.boxShadow, style.borderColor, style.backgroundColor].join("|");
      };
      const chain = [element, element.parentElement, element.parentElement?.parentElement ?? null];
      const focusedLook = chain.map(look);
      element.blur();
      const restingLook = chain.map(look);
      element.focus();
      const box = element.getBoundingClientRect();
      const name =
        element.getAttribute("aria-label") ??
        (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
      const label = `${element.tagName.toLowerCase()} "${name || element.tagName}"`;
      // A date or time field takes a Tab per part (day, month, year) without moving.
      const parts =
        element instanceof HTMLInputElement &&
        ["date", "time", "datetime-local", "month", "week"].includes(element.type);
      return {
        done: false,
        shows: focusedLook.some((value, at) => value !== restingLook[at]),
        onScreen: box.width > 0 && box.height > 0,
        label,
        parts,
        // The same control in the same place.
        path: `${label}@${Math.round(box.x)},${Math.round(box.y)}`,
      } as const;
    });
    if (!focused) continue;
    if (focused.done) break;
    if (!focused.onScreen) found.push(`${where}: focus on something not shown, ${focused.label}`);
    else if (!focused.shows) found.push(`${where}: no visible focus on ${focused.label}`);
    if (focused.parts) continue;
    trail.push(focused.path);
    const [a, b, c, d] = trail.slice(-4);
    if (trail.length >= 3 && trail.at(-1) === trail.at(-2) && trail.at(-2) === trail.at(-3)) {
      found.push(`${where}: the focus is held on ${focused.label}`);
      break;
    }
    if (trail.length >= 4 && a === c && b === d && a !== b) {
      found.push(`${where}: the focus goes round between two controls, ${focused.label}`);
      break;
    }
  }
  return [...new Set(found)];
}

async function shoot(page: Page, name: string): Promise<void> {
  mkdirSync(DIR!, { recursive: true });
  await page.waitForTimeout(600);
  // Pictures below the window load lazily: pass over the page once, so they are in the picture.
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: true });
}

async function sideways(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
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

async function clockNow(page: Page): Promise<number> {
  const { now } = await apiGet<{ now: string }>(page, "/e2e/clock");
  return Date.parse(now);
}

async function advanceClockTo(page: Page, target: number): Promise<void> {
  const now = await clockNow(page);
  if (target > now) await apiPost(page, "/e2e/clock", { advanceMs: Math.ceil(target - now) });
}

/** The day (YYYY-MM-DD) an instant falls on in a time zone. */
function localDay(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ms);
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function firstLine(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split("\n")[0]!.slice(0, 160);
}
