import { expect, test, type Page } from "@playwright/test";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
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
