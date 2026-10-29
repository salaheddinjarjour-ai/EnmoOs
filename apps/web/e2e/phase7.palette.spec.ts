import { expect, test } from "@playwright/test";
import { E2E_ADMIN } from "./env";
import { signIn } from "./helpers";

/*
 * The command palette (Ctrl+K). The search box must take the caret the moment the palette opens:
 * the native <dialog> would otherwise hand the focus to the Close button, and the first letters an
 * operator types would go nowhere. Checked on a first opening and on a second one (the clients are
 * cached then, so the box mounts in the same commit as the dialog opens), then a screen is chosen
 * with Enter.
 */

test.describe.configure({ mode: "serial" });

test("Ctrl+K opens the palette with the caret in the search box, and Enter opens the screen", async ({
  page,
}) => {
  await signIn(page, E2E_ADMIN);
  const box = page.getByPlaceholder("Search clients and screens");
  for (const opening of [1, 2]) {
    await page.keyboard.press("Control+k");
    await expect(box, `opening ${opening}`).toBeFocused();
    await page.keyboard.type("calen");
    await expect(box, `opening ${opening}`).toHaveValue("calen");
    await page.keyboard.press("Escape");
    await expect(box).toBeHidden();
  }
  await page.keyboard.press("Control+k");
  await page.keyboard.type("calendar");
  await expect(page.getByRole("option", { name: /Calendar/ }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/calendar/);
});
