import { expect, test } from "@playwright/test";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { signIn } from "./helpers";

/*
 * Not a test: a camera. Signs in and saves a picture of each address in SHOTS (comma-separated,
 * default a few shell screens) at desktop and phone size into SHOTS_DIR, for looking at layout.
 * With SHOTS_CLIENT set it first creates a client of that name in guided setup, and `{client}` in
 * an address stands for its id. Runs only when SHOTS_DIR is set, so the suite skips it.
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
