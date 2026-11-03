import { expect, test } from "@playwright/test";
import { E2E_ADMIN } from "./env";
import { primaryNav, signIn } from "./helpers";

/*
 * The bar for this product: someone who has never seen it, 15 years old, gets something useful
 * without reading anything first. Signing in lands on one question; the menu says where things are
 * in plain words; a starter button begins the sentence for them.
 */

test("a first-time user lands on one question and can start with one click", async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await signIn(page, E2E_ADMIN);

    await expect(page).toHaveURL(/\/brief$/);
    await expect(page.getByRole("heading", { name: "What do you want to make?" })).toBeVisible();

    // Five places with their names written out, and the rest one click away.
    const nav = primaryNav(page);
    for (const name of ["Home", "To approve", "My work", "Calendar", "Clients"]) {
      await expect(nav.getByRole("link", { name })).toBeVisible();
      await expect(
        nav.getByRole("link", { name }).getByText(name, { exact: true }).first(),
      ).toBeVisible();
    }
    await expect(nav.getByRole("link", { name: "Results" })).toHaveCount(0);
    await nav.getByRole("button", { name: "More" }).click();
    await expect(nav.getByRole("link", { name: "Results" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(nav.getByRole("link", { name: "Results" })).toHaveCount(0);

    await page.screenshot({ path: "/tmp/first-time.png" });

    // A starter button begins the sentence.
    await page.getByRole("button", { name: "A social post" }).click();
    await expect(page.getByLabel("What do you want to make?")).toHaveValue(
      "Make one Instagram post about ",
    );
    await expect(page.getByRole("link", { name: "A logo idea" })).toHaveAttribute("href", "/logo");

    // Asked in words, a logo lands in the same place as the button.
    const box = page.getByLabel("What do you want to make?");
    await box.fill("I need a logo for my bakery");
    await page.getByRole("button", { name: "Make it" }).click();
    await expect(page).toHaveURL(/\/logo\?text=/);
    await expect(page.getByRole("heading", { name: "Logo ideas" })).toBeVisible();
  } finally {
    await context.close();
  }
});
