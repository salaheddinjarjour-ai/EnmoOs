import { expect, test } from "@playwright/test";
import { E2E_ADMIN } from "./env";
import { signIn } from "./helpers";

/*
 * Logo ideas against the mock LLM and MockProvider: from a name to three images, no client on the
 * way. The server only has stand-ins, so the screen has to say so and offer no download.
 */

test.use({ viewport: { width: 1280, height: 1000 } });

test("a name becomes three ideas, and a stand-in is never passed off as a logo", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN);
  await page.goto("/logo?name=Layali%20Tea&text=A%20tea%20house");

  await expect(page.getByRole("heading", { name: "Logo ideas", exact: true })).toBeVisible();
  await expect(page.getByLabel("Business name")).toHaveValue("Layali Tea");
  await expect(page.getByLabel(/What does the business do/)).toHaveValue("A tea house");
  await page.getByRole("button", { name: "Make logo ideas" }).click();

  const set = page.getByRole("region", { name: "Logo ideas for Layali Tea" }).first();
  await expect(set).toBeVisible();

  // It survives a reload: the work lives on the server.
  await page.reload();
  await expect(set).toBeVisible();

  const images = set.getByRole("img");
  await expect(images).toHaveCount(3, { timeout: 90_000 });
  await expect(set.getByText(/Making your logos…/)).toBeHidden({ timeout: 90_000 });
  await expect(set.getByText(/can't draw real logos yet/)).toBeVisible();
  await expect(set.getByText("Stand-in, not a logo")).toHaveCount(3);
  await expect(set.getByRole("button", { name: "Download" })).toHaveCount(0);
  for (const image of await images.all()) {
    await expect(image).toHaveJSProperty("complete", true);
    expect(await image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  }
  await page.screenshot({ path: process.env.LOGO_SCREENSHOT ?? "test-results/logo.png" });

  await set.getByRole("button", { name: "Make 3 more" }).click();
  await expect(page.getByRole("heading", { name: "Earlier logo ideas" })).toBeVisible();
});

test("an empty name is asked for in plain words", async ({ page }) => {
  await signIn(page, E2E_ADMIN);
  await page.goto("/logo");
  await page.getByRole("button", { name: "Make logo ideas" }).click();
  await expect(page.getByText("Type the business name")).toBeVisible();
});

test("work in progress says so in plain words, and a failure offers Try again", async ({
  page,
}) => {
  await signIn(page, E2E_ADMIN);
  const base = {
    businessName: "Layali Tea",
    about: "",
    style: "",
    createdAt: new Date().toISOString(),
  };
  // The mock renders too fast to catch, so the list is answered here.
  await page.route("**/v1/logos", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          json: { items: [{ ...base, id: "a", making: true, error: null, ideas: [] }] },
        })
      : route.continue(),
  );
  await page.goto("/logo");
  await expect(page.getByText(/Making your logos…/)).toBeVisible();

  await page.unroute("**/v1/logos");
  await page.route("**/v1/logos", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          json: {
            items: [
              {
                ...base,
                id: "b",
                making: false,
                error: null,
                ideas: [
                  {
                    id: "i",
                    concept: "A bold letter",
                    state: "failed",
                    url: null,
                    standIn: false,
                    error: "The image service is out of credit, so this logo wasn't drawn.",
                  },
                ],
              },
            ],
          },
        })
      : route.continue(),
  );
  await page.reload();
  await expect(page.getByText(/out of credit/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Logo ideas for Layali Tea" }).getByRole("img"),
  ).toHaveCount(0);
});
