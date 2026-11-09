import { readFileSync } from "node:fs";
import nodePath from "node:path";
import type {
  ApprovalListResponse,
  CampaignDto,
  PostListResponse,
  SchedulePlanResponse,
} from "@enmo/shared";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { API_URL, DESIGN_DAEMON_PORT, E2E_ADMIN, WEB_URL } from "./env";
import { designProjectIdFor, FakeDesignDaemon, solidPng } from "./fake-design";
import { BRIEF_COMPOSER, signIn } from "./helpers";

/*
 * Not a test: a camera. Signs in and saves a picture of each address in SHOTS (comma-separated,
 * default a few shell screens) at desktop and phone size into SHOTS_DIR, for looking at layout.
 * With SHOTS_CLIENT set it first creates a client of that name in guided setup, and `{client}` in
 * an address stands for its id. Runs only when SHOTS_DIR is set, so the suite skips it.
 *
 * With SHOTS_CONVERSATIONS set as well, a second test takes the conversation screens, which no
 * address alone shows: "New conversation" for a client, the one question under the composer, a
 * quick conversation with a finished picture (two versions), and EnmoLab's "From your
 * conversations". `-g conversations` runs only that one.
 *
 * With SHOTS_CAMPAIGN set, a third test takes a campaign's page (`-g campaign` runs only that
 * one): the chat while the plan waits (the plan in two lines), the Plan view, then, once the plan
 * is approved and the mock pipeline has finished five reels, the chat with its five-row tracker,
 * the Agents view, the Activity view with an event chosen, and EnmoLab's deliverables and its
 * Videos shelf, where every item is a stand-in and says so.
 *
 * With SHOTS_DESIGN set, a fourth test takes EnmoLab's Design view (`-g design` runs only that
 * one), against the fake OpenDesign of e2e/fake-design.ts (its page says it is a fake): the
 * workspace open, the workspace not answering, a client in setup, no client chosen, and a server
 * without the workspace; then the open workspace and the not-answering state in the dark
 * appearance. Pictures of the window, since the view is made to fill it.
 *
 * With SHOTS_DESIGN_SYNC set, a fifth test takes designs coming back from Design (`-g "brought
 * back"` runs only that one): a one-post campaign is brought to approval first (mock pictures),
 * and the fake workspace is given a few files (plain shapes and colours, never a person). Then,
 * at each size: the Design view with the file list open, a picture's draft dialog, the picker of
 * what it can replace, (on the desktop) the confirm step and the picture used as the post's next
 * version, EnmoLab's "From Design" shelf, and the asset drawer on the version from Design.
 *
 * With SHOTS_TASKS set, a sixth test takes the team's Tasks board in the full experience (`-g
 * "tasks board"` runs only that one): a client and four tasks are added through the board's API
 * (overdue, due today, in progress, and one for the client given to nobody), then, at each size,
 * Home with "Your tasks", the board, and the client's page with its tasks.
 *
 * With SHOTS_PUBLISHING set, a seventh test takes the publishing plan (`-g "publishing plan"`): a
 * one-post campaign is approved, so the Publisher's time waits for a person. At each size: the
 * plan, the calendar with the suggestion (and its dialog), then on the desktop the change-time
 * form; once approved, the plan's approved list and the calendar; once the post went out as a
 * test and was measured, Results with its test numbers; What we learned (nothing yet: one post is
 * too little for the Analyst); and the client's "Approve each publishing time first".
 */

const DIR = process.env.SHOTS_DIR;
const PATHS = (process.env.SHOTS ?? "/home,/command,/brief,/lab").split(",").filter(Boolean);
const CLIENT = process.env.SHOTS_CLIENT;
const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
] as const;

test("screenshots", async ({ browser }) => {
  test.skip(!DIR, "set SHOTS_DIR to take screenshots");
  test.setTimeout(300_000);
  let clientId = "";
  for (const size of SIZES) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
    });
    const page = await context.newPage();
    try {
      await signIn(page, E2E_ADMIN);
      if (CLIENT && !clientId) {
        const created = await context.request.post(`${API_URL}/v1/clients`, {
          data: { name: CLIENT, website: "https://qahwa.example/", guidedSetup: true },
          headers: { origin: WEB_URL },
        });
        expect(created.ok(), await created.text()).toBe(true);
        clientId = ((await created.json()) as { id: string }).id;
      }
      for (const template of PATHS) {
        const path = template.replaceAll("{client}", clientId);
        await page.goto(path);
        // The realtime stream never lets the network go idle: wait for the screen's title.
        await page
          .getByRole("heading", { level: 1 })
          .first()
          .waitFor({ timeout: 15_000 })
          .catch(() => undefined);
        await page.waitForTimeout(800);
        const slug =
          template
            .replace("{client}", "client")
            .replace(/[^a-z0-9]+/gi, "-")
            .replace(/^-|-$/g, "") || "root";
        await page.screenshot({ path: `${DIR}/${size.name}-${slug}.png`, fullPage: true });
      }
    } finally {
      await context.close();
    }
  }
});

/**
 * Lets pictures and the smooth scroll settle, then saves the whole page from its top: a page
 * scrolled down would be drawn with its sticky bars in the middle.
 */
async function shoot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(900);
  // Pictures below the window load lazily: pass over the page once, so they are in the picture.
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: true });
}

test("screenshots of the conversations screens", async ({ browser }) => {
  test.skip(!DIR || !process.env.SHOTS_CONVERSATIONS, "set SHOTS_DIR and SHOTS_CONVERSATIONS");
  test.setTimeout(300_000);
  const name = CLIENT ?? "Test Cafe";
  let clientId = "";
  let quickPath = "";
  for (const size of SIZES) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
    });
    const page = await context.newPage();
    try {
      await signIn(page, E2E_ADMIN);
      if (!clientId) {
        const headers = { origin: WEB_URL };
        const created = await context.request.post(`${API_URL}/v1/clients`, {
          data: { name, brandVoice: "Calm, warm and plain. Coffee without the fuss." },
          headers,
        });
        expect(created.ok(), await created.text()).toBe(true);
        clientId = ((await created.json()) as { id: string }).id;
        // A second client, so the Brief with nobody chosen has someone to choose between.
        const other = await context.request.post(`${API_URL}/v1/clients`, {
          data: { name: `${name} Bakery` },
          headers,
        });
        expect(other.ok(), await other.text()).toBe(true);

        // A quick conversation with a picture and one change to it, a question, and a campaign.
        await page.goto(`/brief?client=${clientId}`);
        const first = page.getByLabel(BRIEF_COMPOSER);
        await first.fill("Make a picture of a latte on a marble table");
        await first.press("Enter");
        await expect(page).toHaveURL(/\/brief\/c\/[^/]+$/);
        quickPath = new URL(page.url()).pathname;
        const thread = page.getByRole("list", { name: "Conversation" });
        await expect(thread.getByRole("img", { name: "Picture, version 1" })).toBeVisible({
          timeout: 60_000,
        });
        await thread.getByRole("button", { name: "Request a change" }).click();
        const reply = page.getByLabel("Message the Manager");
        await reply.fill("make it warmer");
        await reply.press("Enter");
        await expect(thread.getByRole("img", { name: "Picture, version 2" })).toBeVisible({
          timeout: 60_000,
        });
        for (const words of [
          "What is their tone of voice?",
          "Plan a campaign about the new menu",
        ]) {
          await page.goto(`/brief?client=${clientId}`);
          const composer = page.getByLabel(BRIEF_COMPOSER);
          await composer.fill(words);
          await composer.press("Enter");
          await expect(page).toHaveURL(/\/brief\/[^?]+$/);
          await expect(page.getByRole("list", { name: "Conversation" })).toBeVisible();
        }
      }

      // The Brief with nobody chosen, then "New conversation" for the client.
      await page.goto("/brief");
      await expect(page.getByRole("region", { name: "Choose a client" })).toBeVisible();
      await shoot(page, `${size.name}-brief-choose-client`);
      await page.goto(`/brief?client=${clientId}`);
      await expect(page.getByLabel(BRIEF_COMPOSER)).toBeVisible();
      await shoot(page, `${size.name}-brief-new-conversation`);

      // A starter chosen.
      await page.getByRole("button", { name: "Plan a campaign", exact: true }).click();
      await shoot(page, `${size.name}-brief-starter-chosen`);
      await page.getByRole("button", { name: "Plan a campaign", exact: true }).click();

      // The one question, under the composer.
      const composer = page.getByLabel(BRIEF_COMPOSER);
      await composer.fill("Ramadan offer");
      await composer.press("Enter");
      await expect(page.getByText("Nothing has been made yet.")).toBeVisible();
      await page.waitForTimeout(900);
      // What is in the window once the question has arrived, then the whole page.
      await page.screenshot({ path: `${DIR}/${size.name}-brief-one-question-window.png` });
      await shoot(page, `${size.name}-brief-one-question`);

      // The quick conversation with its finished picture; then with a change being asked for.
      await page.goto(quickPath);
      const pictures = page.getByRole("list", { name: "Conversation" });
      await expect(pictures.getByRole("img", { name: "Picture, version 2" })).toBeVisible();
      await expect(pictures.getByRole("button", { name: "Request a change" })).toBeVisible();
      await shoot(page, `${size.name}-quick-conversation`);
      await pictures.getByRole("button", { name: "Request a change" }).click();
      await page.getByLabel("Message the Manager").fill("a little darker");
      await page.waitForTimeout(600);
      // What is in the window: the composer pinned at the bottom, with the picture it changes.
      await page.screenshot({ path: `${DIR}/${size.name}-quick-conversation-change.png` });
      if (size.name === "mobile") {
        await page.getByRole("button", { name: /^Conversations \(\d+\)$/ }).click();
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${DIR}/${size.name}-conversations-unfolded.png` });
      }

      // EnmoLab: the section, then the picture in the drawer.
      await page.goto(`/lab?client=${clientId}#from-conversations`);
      const kept = page.getByRole("region", { name: "From your conversations" });
      await expect(kept.getByRole("img", { name: "Picture, version 2" })).toBeVisible();
      await shoot(page, `${size.name}-lab-from-conversations`);
      await page.screenshot({ path: `${DIR}/${size.name}-lab-from-conversations-window.png` });
      await kept.getByRole("button", { name: "Open picture, version 2" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${DIR}/${size.name}-lab-picture-drawer.png` });
    } finally {
      await context.close();
    }
  }
});

test("screenshots of the campaign's views", async ({ browser }) => {
  test.skip(!DIR || !process.env.SHOTS_CAMPAIGN, "set SHOTS_DIR and SHOTS_CAMPAIGN");
  test.setTimeout(600_000);
  const name = CLIENT ?? "Test Cafe";
  type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;
  let state: StorageState | undefined;
  let clientId = "";
  let campaignPath = "";

  /** A page of the given size, signed in once and then from the saved session. */
  async function at(size: (typeof SIZES)[number]) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      ...(state ? { storageState: state } : {}),
    });
    const page = await context.newPage();
    if (!state) {
      await signIn(page, E2E_ADMIN);
      state = await context.storageState();
    }
    return { context, page };
  }
  const tools = (page: Page) => page.getByRole("navigation", { name: "Brief tools" });
  const tracker = (page: Page) =>
    page.getByRole("list", { name: "Deliverables" }).locator(":scope > li");

  // Before approval: the chat with the plan in two lines, and the Plan view.
  for (const size of SIZES) {
    const { context, page } = await at(size);
    try {
      if (!campaignPath) {
        const created = await context.request.post(`${API_URL}/v1/clients`, {
          data: { name, brandVoice: "Calm, warm and plain. Coffee without the fuss." },
          headers: { origin: WEB_URL },
        });
        expect(created.ok(), await created.text()).toBe(true);
        clientId = ((await created.json()) as { id: string }).id;
        await page.goto(`/brief?client=${clientId}`);
        const composer = page.getByLabel(BRIEF_COMPOSER);
        await page.getByRole("button", { name: "Plan a campaign", exact: true }).click();
        await composer.fill("Make five short videos about our cold drinks");
        await composer.press("Enter");
        await expect(page).toHaveURL(/\/brief\/[^/?]+$/);
        campaignPath = new URL(page.url()).pathname;
        const plan = page.getByRole("region", { name: "Plan v1" });
        const clarify = page.getByRole("region", { name: "Clarifying question" });
        await expect(clarify.or(plan).first()).toBeVisible({ timeout: 60_000 });
        if (await clarify.isVisible()) {
          await shoot(page, `${size.name}-campaign-chat-question`);
          const answer = clarify.getByLabel("Your answer");
          await answer.fill("Instagram and TikTok, March 1–30");
          await answer.press("Enter");
        }
        await expect(plan).toContainText("Awaiting approval", { timeout: 60_000 });
      }
      await page.goto(campaignPath);
      await expect(page.getByRole("region", { name: "Plan summary" })).toContainText("·");
      await expect(page.getByRole("region", { name: "Plan v1" })).toContainText(
        "Awaiting approval",
      );
      await page.screenshot({ path: `${DIR}/${size.name}-campaign-chat-plan-waiting-window.png` });
      await shoot(page, `${size.name}-campaign-chat-plan-waiting`);

      await tools(page).getByRole("link", { name: "Plan", exact: true }).click();
      const view = page.getByRole("region", { name: "Executable plan · v1" });
      await expect(
        view.getByRole("list", { name: "What will be delivered" }).locator(":scope > li"),
      ).toHaveCount(5);
      await expect(view.getByRole("meter")).toBeVisible();
      await shoot(page, `${size.name}-campaign-plan-view`);
    } finally {
      await context.close();
    }
  }

  // Approve, and wait for the five reels.
  {
    const { context, page } = await at(SIZES[0]);
    try {
      await page.goto(`${campaignPath}?view=plan`);
      await page
        .getByRole("region", { name: "Your decision" })
        .getByRole("button", { name: "Start making it" })
        .click();
      await tools(page).getByRole("link", { name: "Chat", exact: true }).click();
      await expect(tracker(page)).toHaveCount(5);
      // Part of the way through: some steps done, some not.
      await expect(page.getByText(/^The team is working on it/)).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(6_000);
      await shoot(page, `${SIZES[0].name}-campaign-chat-tracker-working`);
      await expect(page.getByText("Done: all 5 posts are ready for you.")).toBeVisible({
        timeout: 240_000,
      });
    } finally {
      await context.close();
    }
  }

  // After production: the tracker, the agents, the record, and EnmoLab.
  for (const size of SIZES) {
    const { context, page } = await at(size);
    try {
      await page.goto(campaignPath);
      await expect(tracker(page)).toHaveCount(5);
      await expect(page.getByRole("list", { name: "Posts for approval" })).toBeVisible();
      await page.screenshot({ path: `${DIR}/${size.name}-campaign-chat-tracker-window.png` });
      await shoot(page, `${size.name}-campaign-chat-tracker`);
      // The same page with the conversation folded.
      await page.getByRole("button", { name: /^Conversation \d+ messages?$/ }).click();
      await shoot(page, `${size.name}-campaign-chat-folded`);
      await page.getByRole("button", { name: /^Conversation \d+ messages?$/ }).click();

      // The plan once it is approved: each row with where its post really stands.
      await tools(page).getByRole("link", { name: "Plan", exact: true }).click();
      await expect(
        page
          .getByRole("region", { name: "Executable plan · v1" })
          .getByRole("list", { name: "What will be delivered" })
          .getByText(/ready to review$/),
      ).toHaveCount(5);
      await shoot(page, `${size.name}-campaign-plan-view-approved`);

      await tools(page).getByRole("link", { name: "Agents", exact: true }).click();
      const agents = page.getByRole("region", { name: "Agent results" });
      await expect(agents.getByRole("list", { name: "Agents" }).getByRole("article")).toHaveCount(
        5,
      );
      await shoot(page, `${size.name}-campaign-agents`);

      await tools(page).getByRole("link", { name: "Activity", exact: true }).click();
      const activity = page.getByRole("region", { name: "Activity", exact: true });
      const finished = activity.locator("button[data-event]").filter({ hasText: /took / }).first();
      await finished.click();
      await expect(
        activity.getByRole("region", { name: "Selected" }).getByRole("button", {
          name: "Open the full record",
        }),
      ).toBeVisible();
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${DIR}/${size.name}-campaign-activity-selected-window.png` });
      await shoot(page, `${size.name}-campaign-activity-selected`);

      // EnmoLab: the deliverables, then the Videos shelf of the shots.
      await page.goto(`/lab?client=${clientId}`);
      await expect(
        page.getByRole("list", { name: "Deliverables" }).getByRole("article"),
      ).toHaveCount(5);
      await page
        .getByRole("group", { name: "Kind" })
        .getByRole("button", { name: "Videos" })
        .click();
      await shoot(page, `${size.name}-campaign-lab-deliverables-videos`);
      await page.getByRole("tab", { name: /^Shots/ }).click();
      await page
        .getByRole("tablist", { name: "Shelves" })
        .getByRole("tab", { name: "Videos" })
        .click();
      await expect(
        page.getByRole("list", { name: "Takes" }).getByRole("article").first(),
      ).toBeVisible();
      await shoot(page, `${size.name}-campaign-lab-shots-videos`);
    } finally {
      await context.close();
    }
  }

  // The dark appearance: what is in the window on each view.
  {
    const { context, page } = await at(SIZES[0]);
    try {
      await context.addInitScript(() => {
        try {
          window.localStorage.setItem("enmo-theme", "dark");
        } catch {
          // No storage: the pictures are then of the light appearance.
        }
      });
      for (const [search, view] of [
        ["", "chat-tracker"],
        ["?view=plan", "plan-view-approved"],
        ["?view=agents", "agents"],
        ["?view=activity", "activity"],
      ] as const) {
        await page.goto(`${campaignPath}${search}`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        if (view === "activity") {
          await page.locator("button[data-event]").filter({ hasText: /took / }).first().click();
        }
        await page.waitForTimeout(1_500);
        await page.screenshot({ path: `${DIR}/dark-campaign-${view}-window.png` });
      }
      await page.goto(`/lab?client=${clientId}&tab=assets&kind=VIDEO`);
      await expect(
        page.getByRole("list", { name: "Takes" }).getByRole("article").first(),
      ).toBeVisible();
      await page.waitForTimeout(1_500);
      await page.screenshot({ path: `${DIR}/dark-campaign-lab-shots-videos-window.png` });
    } finally {
      await context.close();
    }
  }
});

test("screenshots of the design workspace", async ({ browser }) => {
  test.skip(!DIR || !process.env.SHOTS_DESIGN, "set SHOTS_DIR and SHOTS_DESIGN");
  test.setTimeout(300_000);
  const name = CLIENT ?? "Test Cafe";
  type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;
  let state: StorageState | undefined;
  let clientId = "";
  let setupId = "";
  const daemon = new FakeDesignDaemon(DESIGN_DAEMON_PORT);
  await daemon.start();

  const view = (page: Page) => page.getByRole("region", { name: /^Design workspace/ });
  const workspace = (page: Page) =>
    page.frameLocator("iframe").getByRole("heading", { name: /^Fake design workspace for / });
  /** A page of the given size, signed in once and then from the saved session. */
  async function at(size: { width: number; height: number }, dark = false) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      ...(state ? { storageState: state } : {}),
    });
    if (dark) {
      await context.addInitScript(() => {
        try {
          window.localStorage.setItem("enmo-theme", "dark");
        } catch {
          // No storage: the pictures are then of the light appearance.
        }
      });
    }
    const page = await context.newPage();
    if (!state) {
      await signIn(page, E2E_ADMIN);
      state = await context.storageState();
      const headers = { origin: WEB_URL };
      const created = await context.request.post(`${API_URL}/v1/clients`, {
        data: { name, brandVoice: "Calm, warm and plain. Coffee without the fuss." },
        headers,
      });
      expect(created.ok(), await created.text()).toBe(true);
      clientId = ((await created.json()) as { id: string }).id;
      const inSetup = await context.request.post(`${API_URL}/v1/clients`, {
        data: { name: `${name} Bakery`, guidedSetup: true },
        headers,
      });
      expect(inSetup.ok(), await inSetup.text()).toBe(true);
      setupId = ((await inSetup.json()) as { id: string }).id;
    }
    return { context, page };
  }
  /** What is in the window: the view is made to fill it. */
  async function snap(page: Page, file: string) {
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${DIR}/${file}.png` });
  }

  try {
    for (const size of SIZES) {
      const { context, page } = await at(size);
      try {
        // The client's workspace, open (the fake one, which says so).
        await page.goto(`/lab?client=${clientId}&view=design`);
        await expect(workspace(page)).toBeVisible();
        await snap(page, `${size.name}-design-workspace`);

        // The workspace stopped answering while a changed brand waits to be written in.
        await daemon.stop();
        const changed = await context.request.patch(`${API_URL}/v1/clients/${clientId}`, {
          data: { brandVoice: `Calm, warm and plain (${size.name}).` },
          headers: { origin: WEB_URL },
        });
        expect(changed.ok(), await changed.text()).toBe(true);
        await view(page).getByRole("button", { name: "Reload", exact: true }).click();
        await expect(view(page).getByRole("alert")).toBeVisible();
        await snap(page, `${size.name}-design-not-answering`);
        await daemon.start();

        // A client still in setup.
        await page.goto(`/lab?client=${setupId}&view=design`);
        await expect(view(page).getByText("is still being set up")).toBeVisible();
        await snap(page, `${size.name}-design-in-setup`);

        // No client chosen.
        await page.goto("/lab?view=design");
        await expect(page.getByRole("region", { name: "Choose a client" })).toBeVisible();
        await snap(page, `${size.name}-design-choose-client`);

        // A server without the workspace.
        await page.route(/\/v1\/capabilities$/, async (route) => {
          const response = await route.fetch();
          const body = (await response.json()) as Record<string, unknown>;
          await route.fulfill({
            response,
            json: { ...body, design: { available: false, origin: null } },
          });
        });
        await page.goto(`/lab?client=${clientId}&view=design`);
        await expect(view(page).getByText("isn't set up on this server")).toBeVisible();
        await snap(page, `${size.name}-design-not-set-up`);
      } finally {
        await context.close();
      }
    }

    // The dark appearance: the workspace open, and the workspace not answering.
    const { context, page } = await at(SIZES[0], true);
    try {
      await page.goto(`/lab?client=${clientId}&view=design`);
      await expect(workspace(page)).toBeVisible();
      await snap(page, "dark-design-workspace");
      await daemon.stop();
      const changed = await context.request.patch(`${API_URL}/v1/clients/${clientId}`, {
        data: { brandVoice: "Calm, warm and plain (dark)." },
        headers: { origin: WEB_URL },
      });
      expect(changed.ok(), await changed.text()).toBe(true);
      await view(page).getByRole("button", { name: "Reload", exact: true }).click();
      await expect(view(page).getByRole("alert")).toBeVisible();
      await snap(page, "dark-design-not-answering");
    } finally {
      await context.close();
    }
  } finally {
    await daemon.stop();
  }
});

test("screenshots of designs brought back from Design", async ({ browser }) => {
  test.skip(!DIR || !process.env.SHOTS_DESIGN_SYNC, "set SHOTS_DIR and SHOTS_DESIGN_SYNC");
  test.setTimeout(480_000);
  const name = CLIENT ?? "Test Cafe";
  const headers = { origin: WEB_URL };
  type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;
  const daemon = new FakeDesignDaemon(DESIGN_DAEMON_PORT);
  await daemon.start();

  // Beside the workspace on the desktop; a modal sheet on the phone.
  const panel = (page: Page) =>
    page
      .getByRole("complementary", { name: "Bring into EnmoLab" })
      .or(page.getByRole("dialog", { name: "Bring into EnmoLab" }));
  const row = (page: Page, file: string) =>
    panel(page)
      .getByRole("listitem")
      .filter({ has: page.getByText(file, { exact: true }) });
  /** What is in the window. */
  async function snap(page: Page, file: string) {
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${DIR}/${file}.png` });
  }

  try {
    // A client with one post in approval, and a design project with a few files in it.
    const setup = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    let state: StorageState;
    let clientId = "";
    let ref = "";
    try {
      const page = await setup.newPage();
      await signIn(page, E2E_ADMIN);
      state = await setup.storageState();
      const created = await setup.request.post(`${API_URL}/v1/clients`, {
        data: { name, brandVoice: "Calm, green and plain. Iced drinks first." },
        headers,
      });
      expect(created.ok(), await created.text()).toBe(true);
      clientId = ((await created.json()) as { id: string }).id;
      const campaign = await setup.request.post(`${API_URL}/v1/campaigns`, {
        data: {
          clientId,
          message: `Spring campaign for ${name}: 1 static on Instagram, March 1–30, push the iced line`,
        },
        headers,
      });
      expect(campaign.ok(), await campaign.text()).toBe(true);
      const campaignId = ((await campaign.json()) as CampaignDto).id;
      let graphId = "";
      await expect
        .poll(
          async () => {
            const read = await setup.request.get(`${API_URL}/v1/campaigns/${campaignId}`);
            const latest = ((await read.json()) as CampaignDto).latestGraph;
            graphId = latest?.status === "PROPOSED" ? latest.id : "";
            return graphId;
          },
          { timeout: 90_000, intervals: [1_000] },
        )
        .not.toBe("");
      const approved = await setup.request.post(`${API_URL}/v1/task-graphs/${graphId}/approve`, {
        headers,
      });
      expect(approved.ok(), await approved.text()).toBe(true);
      await expect
        .poll(
          async () => {
            const read = await setup.request.get(`${API_URL}/v1/posts`, {
              params: { campaignId },
            });
            const { items } = (await read.json()) as PostListResponse;
            ref = items[0]?.ref ?? "";
            return items.map(
              (post) =>
                `${post.status} ${post.currentAssets.length > 0 && post.currentAssets.every((take) => take.status === "READY")}`,
            );
          },
          { timeout: 180_000, intervals: [2_000] },
        )
        .toEqual(["PENDING_APPROVAL true"]);
    } finally {
      await setup.close();
    }
    const projectId = designProjectIdFor(clientId);
    const now = Date.now();
    const files: Array<[string, Buffer, string]> = [
      ["social/spring-story.png", solidPng(540, 960, [38, 92, 70]), "image/png"],
      ["social/spring-story-amber.png", solidPng(540, 960, [176, 112, 40]), "image/png"],
      ["square-post.png", solidPng(600, 600, [60, 74, 120]), "image/png"],
      [
        "teaser.mp4",
        readFileSync(
          nodePath.resolve(
            import.meta.dirname,
            "../../api/test/fixtures/design/portrait-faststart.mp4",
          ),
        ),
        "video/mp4",
      ],
      [
        "landing.html",
        Buffer.from("<!doctype html><title>Spring</title><h1>Iced, all spring</h1>"),
        "text/html",
      ],
      ["exports/empty.png", Buffer.alloc(0), "image/png"],
    ];
    files.forEach(([path, bytes, mime], index) =>
      daemon.addFile(projectId, path, bytes, { mime, mtime: now - index * 60_000 + 0.5 }),
    );

    for (const size of SIZES) {
      const desktop = size.name === "desktop";
      const picture = desktop ? "spring-story.png" : "spring-story-amber.png";
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        storageState: state,
      });
      const page = await context.newPage();
      try {
        // The Design view with the project's files beside the workspace (over it on a phone).
        await page.goto(`/lab?client=${clientId}&view=design`);
        await expect(
          page.frameLocator("iframe").getByRole("heading", { name: /^Fake design workspace for / }),
        ).toBeVisible();
        if (desktop) {
          // Some of what comes back first, so the list shows each state.
          await page.getByRole("button", { name: "Bring into EnmoLab", exact: true }).click();
          for (const file of ["landing.html", "teaser.mp4"]) {
            await row(page, file)
              .getByRole("button", { name: `Bring in ${file}` })
              .click();
            await expect(page.getByRole("dialog", { name: file })).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(page.getByRole("dialog", { name: file })).toBeHidden();
          }
        } else {
          await page.getByRole("button", { name: "Bring into EnmoLab", exact: true }).click();
        }
        await expect(row(page, picture)).toBeVisible();
        await snap(page, `${size.name}-design-sync-panel`);

        // A picture's draft, loaded.
        await row(page, picture)
          .getByRole("button", { name: `Bring in ${picture}` })
          .click();
        const dialog = page.getByRole("dialog", { name: picture });
        await expect(dialog).toBeVisible();
        await expect
          .poll(() =>
            dialog
              .getByRole("img")
              .first()
              .evaluate((element) => (element as HTMLImageElement).naturalWidth),
          )
          .toBeGreaterThan(0);
        await snap(page, `${size.name}-design-sync-draft`);

        // What it can replace.
        await dialog.getByRole("button", { name: "Use as the next version of…" }).click();
        const target = dialog
          .getByRole("list", { name: "Shots of posts" })
          .getByRole("button")
          .first();
        await expect(target).toBeVisible();
        await snap(page, `${size.name}-design-sync-picker`);
        if (desktop) {
          await target.click();
          await expect(dialog.getByRole("note")).toContainText(`Makes it v2 of ${ref}'s shot.`);
          await snap(page, `${size.name}-design-sync-confirm`);
          await dialog.getByRole("button", { name: "Use it", exact: true }).click();
          await expect(dialog).toContainText("In use as v2");
          await snap(page, `${size.name}-design-sync-used`);
        }
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();

        // EnmoLab's "From Design" shelf.
        await page.goto(`/lab?client=${clientId}`);
        const shelf = page.getByRole("region", { name: "From Design", exact: true });
        await expect(shelf).toBeVisible();
        await shelf.scrollIntoViewIfNeeded();
        await snap(page, `${size.name}-design-sync-shelf`);

        // The version from Design, in the asset drawer.
        await shelf.getByRole("button", { name: "Open spring-story.png" }).click();
        const used = page.getByRole("dialog", { name: "spring-story.png" });
        await used.getByRole("button", { name: "Open v2", exact: true }).click();
        const drawer = page.getByRole("dialog").filter({ hasText: "Brought in from Design" });
        await expect(drawer).toBeVisible();
        await page.waitForTimeout(1_000);
        await snap(page, `${size.name}-design-sync-drawer`);
        // ...and further down, where it says where it came from.
        await drawer.getByText("Brought in from Design", { exact: true }).scrollIntoViewIfNeeded();
        await snap(page, `${size.name}-design-sync-drawer-origin`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await daemon.stop();
  }
});

test("screenshots of the tasks board", async ({ browser }) => {
  test.skip(!DIR || !process.env.SHOTS_TASKS, "set SHOTS_DIR and SHOTS_TASKS");
  test.setTimeout(240_000);
  const headers = { origin: WEB_URL };
  const day = (offset: number) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    const month = String(date.getMonth() + 1).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, "0")}`;
  };

  // Seeded once, by the admin, through the board's own API.
  const seed = await browser.newContext();
  const seedPage = await seed.newPage();
  let clientId = "";
  try {
    await signIn(seedPage, E2E_ADMIN);
    const me = (await (await seedPage.request.get(`${API_URL}/v1/auth/me`)).json()) as {
      user: { id: string };
    };
    const client = await seedPage.request.post(`${API_URL}/v1/clients`, {
      data: { name: "Test Cafe" },
      headers,
    });
    expect(client.ok(), await client.text()).toBe(true);
    clientId = ((await client.json()) as { id: string }).id;
    const tasks = [
      {
        title: "Renew the website domain",
        assigneeId: me.user.id,
        dueDate: day(-2),
        priority: "URGENT",
      },
      {
        title: "Send Test Cafe the November report",
        assigneeId: me.user.id,
        clientId,
        dueDate: day(0),
        priority: "HIGH",
      },
      {
        title: "Check the Arabic captions on the reel",
        assigneeId: me.user.id,
        clientId,
        status: "IN_PROGRESS",
        dueDate: day(3),
      },
      { title: "Book the photographer for Saturday", clientId },
    ];
    for (const data of tasks) {
      const made = await seedPage.request.post(`${API_URL}/v1/team-tasks`, { data, headers });
      expect(made.status(), await made.text()).toBe(201);
    }
  } finally {
    await seed.close();
  }

  for (const size of SIZES) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
    });
    const page = await context.newPage();
    try {
      await signIn(page, E2E_ADMIN);
      for (const [slug, path, ready] of [
        ["home", "/home", "Your tasks"],
        ["board", "/tasks", "Tasks"],
        ["client", `/clients/${clientId}`, "Test Cafe"],
      ] as const) {
        await page.goto(path);
        await page.getByRole("heading", { name: ready }).first().waitFor({ timeout: 15_000 });
        await page.waitForTimeout(900);
        await page.screenshot({ path: `${DIR}/${size.name}-tasks-${slug}.png`, fullPage: true });
      }
    } finally {
      await context.close();
    }
  }
});

test("screenshots of the publishing plan", async ({ browser }) => {
  test.skip(!DIR || !process.env.SHOTS_PUBLISHING, "set SHOTS_DIR and SHOTS_PUBLISHING");
  test.setTimeout(600_000);
  const name = CLIENT ?? "Test Cafe";
  const headers = { origin: WEB_URL };
  const zone = "Asia/Riyadh";
  type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;
  let state: StorageState | undefined;
  let clientId = "";
  let campaignId = "";

  /** A page of the given size, signed in from the saved session. */
  async function at(size: { width: number; height: number }) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      ...(state ? { storageState: state } : {}),
    });
    return { context, page: await context.newPage() };
  }
  async function snap(page: Page, file: string, full = false) {
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${DIR}/${file}.png`, fullPage: full });
  }
  async function api<T>(page: Page, method: "GET" | "POST", path: string, data?: unknown) {
    const response =
      method === "GET"
        ? await page.request.get(`${API_URL}/v1${path}`)
        : await page.request.post(`${API_URL}/v1${path}`, { data: data ?? {}, headers });
    expect(response.ok(), `${method} ${path} → ${response.status()}`).toBe(true);
    return (await response.json()) as T;
  }
  const plan = (page: Page) =>
    api<SchedulePlanResponse>(page, "GET", `/schedule-proposals?clientId=${clientId}`);
  /** Every size, one page each: `shoot` takes its pictures. */
  async function each(shoot: (page: Page, size: (typeof SIZES)[number]) => Promise<void>) {
    for (const size of SIZES) {
      const { context, page } = await at(size);
      try {
        await shoot(page, size);
      } finally {
        await context.close();
      }
    }
  }

  // A client in Riyadh with one post approved: its time waits in the plan.
  {
    const { context, page } = await at(SIZES[0]);
    try {
      await signIn(page, E2E_ADMIN);
      state = await context.storageState();
      const created = await api<{ id: string }>(page, "POST", "/clients", {
        name,
        timezone: zone,
        brandVoice: "Calm, green and plain. Iced drinks first.",
        enabledPlatforms: ["INSTAGRAM"],
      });
      clientId = created.id;
      const { now } = await api<{ now: string }>(page, "GET", "/e2e/clock");
      const day = (offset: number) =>
        new Date(Date.parse(now) + offset * 86_400_000).toISOString().slice(0, 10);
      const campaign = await api<CampaignDto>(page, "POST", "/campaigns", {
        clientId,
        message: `Spring campaign for ${name}: 1 static on Instagram, ${day(2)} to ${day(8)}, push the iced line`,
      });
      campaignId = campaign.id;
      let graphId = "";
      await expect
        .poll(
          async () => {
            const latest = (await api<CampaignDto>(page, "GET", `/campaigns/${campaignId}`))
              .latestGraph;
            graphId = latest?.status === "PROPOSED" ? latest.id : "";
            return graphId;
          },
          { timeout: 90_000, intervals: [1_000] },
        )
        .not.toBe("");
      await api(page, "POST", `/task-graphs/${graphId}/approve`);
      await expect
        .poll(
          async () =>
            (await api<PostListResponse>(page, "GET", `/posts?campaignId=${campaignId}`)).items.map(
              (post) => post.status,
            ),
          { timeout: 180_000, intervals: [2_000] },
        )
        .toEqual(["PENDING_APPROVAL"]);
      const rounds = await api<ApprovalListResponse>(
        page,
        "GET",
        `/approvals?campaignId=${campaignId}`,
      );
      await api(page, "POST", `/approvals/${rounds.items[0]!.id}/decision`, {
        decision: "APPROVE",
      });
      await expect.poll(async () => (await plan(page)).waiting.length, { timeout: 60_000 }).toBe(1);
    } finally {
      await context.close();
    }
  }

  const planPath = `/calendar/plan?client=${clientId}`;
  const waitingRow = (page: Page) =>
    page.getByRole("list", { name: "Waiting for approval" }).getByRole("listitem").first();

  // The plan, waiting; the calendar with the suggestion, and its dialog.
  await each(async (page, size) => {
    await page.goto(planPath);
    await expect(waitingRow(page)).toBeVisible();
    await snap(page, `${size.name}-publishing-plan-waiting`, true);
    const month = (await plan(page)).waiting[0]!.localDate.slice(0, 7);
    await page.goto(`/calendar?client=${clientId}&month=${month}`);
    const chip = page.getByRole("button", { name: /suggested, waiting for approval/ }).first();
    await expect(chip).toBeVisible();
    await snap(page, `${size.name}-calendar-suggested`);
    await chip.click();
    await expect(page.getByRole("link", { name: "Open the publishing plan" })).toBeVisible();
    await snap(page, `${size.name}-calendar-suggested-dialog`);
    if (size.name === "desktop") {
      await page.getByRole("button", { name: "Change time" }).click();
      await expect(page.getByRole("form", { name: "Change the time" })).toBeVisible();
      await snap(page, `${size.name}-calendar-change-time`);
      await page.goto(planPath);
      await waitingRow(page).getByRole("button", { name: "Change time" }).click();
      await expect(page.getByRole("form", { name: "Change the time" })).toBeVisible();
      await snap(page, `${size.name}-publishing-plan-change-time`);
    }
  });

  // Approved: the plan's approved list and the calendar.
  {
    const { context, page } = await at(SIZES[0]);
    try {
      await page.goto(planPath);
      await waitingRow(page)
        .getByRole("button", { name: /^Approve / })
        .click();
      await expect(page.getByRole("list", { name: "Approved" })).toBeVisible();
    } finally {
      await context.close();
    }
  }
  const approved = await (async () => {
    const { context, page } = await at(SIZES[0]);
    try {
      return (await plan(page)).approved[0]!;
    } finally {
      await context.close();
    }
  })();
  await each(async (page, size) => {
    await page.goto(planPath);
    await expect(page.getByRole("list", { name: "Approved" })).toBeVisible();
    await snap(page, `${size.name}-publishing-plan-approved`, true);
    await page.goto(`/calendar?client=${clientId}&month=${approved.localDate.slice(0, 7)}`);
    await expect(page.getByRole("button", { name: /· Scheduled ·/ }).first()).toBeVisible();
    await snap(page, `${size.name}-calendar-scheduled`);
  });

  // It goes out as a test at its slot and is measured: Results label the test numbers.
  {
    const { context, page } = await at(SIZES[0]);
    try {
      const { now } = await api<{ now: string }>(page, "GET", "/e2e/clock");
      const ahead = Date.parse(approved.slotStart) + 60_000 - Date.parse(now);
      if (ahead > 0) await api(page, "POST", "/e2e/clock", { advanceMs: ahead });
      await api(page, "POST", "/e2e/ticks/publish");
      await expect
        .poll(
          async () =>
            (
              await api<PostListResponse>(page, "GET", `/posts?campaignId=${campaignId}`)
            ).items[0]!.publishing.map((entry) => entry.status),
          { timeout: 45_000 },
        )
        .toEqual(["PUBLISHED"]);
      await api(page, "POST", "/e2e/clock", { advanceMs: 73 * 3_600_000 });
      await api(page, "POST", "/e2e/ticks/metrics");
      await expect
        .poll(
          async () =>
            (
              await api<{ testPosts: number }>(
                page,
                "GET",
                `/results?clientId=${clientId}&campaignId=${campaignId}`,
              )
            ).testPosts,
          { timeout: 45_000 },
        )
        .toBe(1);
    } finally {
      await context.close();
    }
  }
  await each(async (page, size) => {
    await page.goto(`/results?client=${clientId}&campaign=${campaignId}`);
    await expect(page.getByRole("note").filter({ hasText: "test numbers" })).toBeVisible();
    await snap(page, `${size.name}-results-test-numbers`, true);
    await page.goto(`/results/insights?client=${clientId}`);
    await expect(page.getByRole("heading", { level: 1, name: "What we learned" })).toBeVisible();
    await snap(page, `${size.name}-insights-empty`);
    if (size.name === "desktop") {
      await page.goto(`/clients/${clientId}?tab=client-access`);
      await expect(
        page.getByRole("checkbox", { name: /Approve each publishing time first/ }),
      ).toBeVisible();
      await snap(page, `${size.name}-client-schedule-setting`);
    }
  });
});
