import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN } from "./env";
import { BRIEF_COMPOSER, primaryNav, signIn } from "./helpers";

/*
 * The client bar: the one place to say which client the work is for. Picking a client keeps the
 * screen and swaps the client, the choice follows from screen to screen, and a client a screen
 * shows by default (Results' first client) is named in the bar without being carried anywhere.
 */

const FIRST = "Aaa Shell Bakery";
const SECOND = "Zzz Shell Cafe";

function clientPicker(page: Page): Locator {
  return page.getByLabel("Client", { exact: true });
}

async function selectedClient(page: Page): Promise<string> {
  return clientPicker(page).evaluate(
    (select: HTMLSelectElement) => select.selectedOptions[0]?.textContent ?? "",
  );
}

async function addClient(page: Page, name: string): Promise<void> {
  await page.goto("/clients");
  await page.getByRole("button", { name: "New client" }).click();
  const dialog = page.getByRole("dialog", { name: "New client" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Create client" }).click();
  await expect(dialog).toBeHidden();
  // The new client's page opens.
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page).toHaveURL(/\/clients\/[^/]+$/);
}

test("the client bar keeps the screen, swaps the client, and never picks one for you", async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await signIn(page, E2E_ADMIN);
    await addClient(page, FIRST);
    await addClient(page, SECOND);
    const nav = primaryNav(page);

    // On a client's own page (the new client's opens once it is created) the bar names that
    // client, and picking another opens that project.
    await expect(page).toHaveURL(/\/clients\/[^/]+$/);
    await expect.poll(() => selectedClient(page)).toBe(SECOND);
    await clientPicker(page).selectOption({ label: FIRST });
    await expect(page.getByRole("heading", { level: 1, name: FIRST })).toBeVisible();
    await expect(page).toHaveURL(/\/clients\/[^/]+$/);

    // The Calendar shows every client until one is picked; the month in the address is kept.
    await page.goto("/calendar?month=2027-03");
    expect(await selectedClient(page)).toBe("All clients");
    await clientPicker(page).selectOption({ label: SECOND });
    await expect(page).toHaveURL(/\/calendar\?month=2027-03&client=[^&]+$/);
    expect(await selectedClient(page)).toBe(SECOND);

    // After a pick the keyboard is back on the page: "G then L" is a shortcut, not a client search.
    await expect(clientPicker(page)).not.toBeFocused();
    await page.keyboard.press("g");
    await page.keyboard.press("v");
    await expect(page).toHaveURL(/\/lab\?client=[^&]+$/);
    expect(await selectedClient(page)).toBe(SECOND);

    // The chosen client follows to the next screen, and "All clients" lets go of it.
    await nav.getByRole("link", { name: "Calendar", exact: true }).click();
    await expect(page).toHaveURL(/\/calendar\?client=[^&]+$/);
    await clientPicker(page).selectOption({ label: "All clients" });
    await expect(page).toHaveURL(/\/calendar$/);

    // Results always shows one client. With none chosen it shows the first and the bar says so,
    // but the address stays clean, so going back to the Calendar is still every client's.
    await nav.getByRole("link", { name: "Results", exact: true }).click();
    await expect(page).toHaveURL(/\/results$/);
    await expect.poll(() => selectedClient(page)).toBe(FIRST);
    await expect(clientPicker(page).getByRole("option", { name: "All clients" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Calendar", exact: true })).toHaveAttribute(
      "href",
      "/calendar",
    );
    await nav.getByRole("link", { name: "Calendar", exact: true }).click();
    await expect(page).toHaveURL(/\/calendar$/);
    expect(await selectedClient(page)).toBe("All clients");

    // Choosing a client on Results is a choice like any other: it is in the address and it follows.
    await page.goto("/results");
    await expect.poll(() => selectedClient(page)).toBe(FIRST);
    await clientPicker(page).selectOption({ label: SECOND });
    await expect(page).toHaveURL(/\/results\?client=[^&]+$/);
    await expect(nav.getByRole("link", { name: "Calendar", exact: true })).toHaveAttribute(
      "href",
      /\/calendar\?client=/,
    );

    // Home's two ways to start are two different starts. "Start a campaign" opens the Brief with
    // that starter chosen; with several clients and none chosen it first asks which client it is
    // for, and the start is kept through the choice.
    await page.goto("/home");
    await page.getByRole("link", { name: /Start a campaign/ }).click();
    await expect(page).toHaveURL(/\/brief\?start=campaign$/);
    const choose = page.getByRole("region", { name: "Choose a client" });
    await expect(choose).toBeVisible();
    await expect(page.getByLabel(BRIEF_COMPOSER)).toHaveCount(0);
    await choose.getByRole("link", { name: SECOND, exact: true }).click();
    await expect(page).toHaveURL(/\/brief\?start=campaign&client=[^&]+$/);
    await expect.poll(() => selectedClient(page)).toBe(SECOND);
    await expect(
      page.getByRole("button", { name: "Plan a campaign", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel(BRIEF_COMPOSER)).toHaveValue("Plan a campaign about ");

    // Screens about the whole workspace have no client bar.
    await page.goto("/team");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(clientPicker(page)).toHaveCount(0);
  } finally {
    await context.close();
  }
});
