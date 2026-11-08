import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { API_URL, DESIGN_DAEMON_PORT, E2E_ADMIN, WEB_URL } from "./env";
import { FakeDesignDaemon } from "./fake-design";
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
