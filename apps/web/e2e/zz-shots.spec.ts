import { test } from "@playwright/test";
import { E2E_ADMIN } from "./env";
import { signIn } from "./helpers";

/*
 * Not a test: a camera. Signs in and saves a picture of each address in SHOTS (comma-separated,
 * default a few shell screens) at desktop and phone size into SHOTS_DIR, for looking at layout.
 * Runs only when SHOTS_DIR is set, so the suite skips it.
 */

const DIR = process.env.SHOTS_DIR;
const PATHS = (process.env.SHOTS ?? "/home,/command,/brief,/lab").split(",").filter(Boolean);
const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
] as const;

test("screenshots", async ({ browser }) => {
  test.skip(!DIR, "set SHOTS_DIR to take screenshots");
  test.setTimeout(300_000);
  for (const size of SIZES) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
    });
    const page = await context.newPage();
    try {
      await signIn(page, E2E_ADMIN);
      for (const path of PATHS) {
        await page.goto(path);
        // The realtime stream never lets the network go idle: wait for the screen's title.
        await page
          .getByRole("heading", { level: 1 })
          .first()
          .waitFor({ timeout: 15_000 })
          .catch(() => undefined);
        await page.waitForTimeout(800);
        const slug = path.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "root";
        await page.screenshot({ path: `${DIR}/${size.name}-${slug}.png` });
      }
    } finally {
      await context.close();
    }
  }
});
