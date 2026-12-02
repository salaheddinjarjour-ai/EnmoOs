import { expect, test, type Page } from "@playwright/test";
import type { CreateInviteResponse } from "@enmo/shared";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { signIn } from "./helpers";

/*
 * The app in Arabic: the switch on the sign-in page and in the account menu, a layout that runs from
 * right to left, and a choice that follows the account to another browser. That every text has its
 * Arabic is src/i18n/messages.test.ts. A teammate of its own, so no other test's account changes.
 */

const SUFFIX = Date.now().toString(36);
const TEAMMATE = {
  email: `arabic-${SUFFIX}@enmo.test`,
  name: `Amal Arabic ${SUFFIX}`,
  password: "a-passphrase-for-amal",
};
const headers = { origin: WEB_URL };

async function addTeammate(admin: Page): Promise<void> {
  const invited = await admin.request.post(`${API_URL}/v1/invites`, {
    data: { email: TEAMMATE.email, role: "EDITOR" },
    headers,
  });
  expect(invited.status(), await invited.text()).toBe(201);
  const { token } = (await invited.json()) as CreateInviteResponse;
  const context = await admin.context().browser()!.newContext();
  const accepted = await context.request.post(`${API_URL}/v1/invites/${token}/accept`, {
    data: { name: TEAMMATE.name, password: TEAMMATE.password },
    headers,
  });
  expect(accepted.status(), await accepted.text()).toBe(200);
  await context.close();
}

async function expectArabicTasks(page: Page): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.getByRole("heading", { level: 1, name: "المهام" })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test("the app runs in Arabic, and the choice follows the account", async ({ browser }) => {
  const adminContext = await browser.newContext();
  const theirContext = await browser.newContext();
  const visitorContext = await browser.newContext();
  try {
    const admin = await adminContext.newPage();
    await signIn(admin, E2E_ADMIN);
    await addTeammate(admin);

    // Before signing in: the sign-in page has the switch too.
    const visitor = await visitorContext.newPage();
    await visitor.goto("/login");
    await visitor.getByRole("button", { name: "العربية" }).click();
    await expect(visitor.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(visitor.getByRole("button", { name: "تسجيل الدخول" })).toBeVisible();
    await visitor.getByRole("button", { name: "English" }).click();
    await expect(visitor.getByRole("button", { name: "Sign in" })).toBeVisible();

    // Signed in: the account menu, and the account remembers.
    const page = await theirContext.newPage();
    await signIn(page, TEAMMATE);
    await page.goto("/tasks");
    const saved = page.waitForResponse(
      (response) => response.url().endsWith("/auth/language") && response.ok(),
    );
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "العربية" }).click();
    await expectArabicTasks(page);
    await saved;

    // Another browser, where nothing was chosen, opens in Arabic because the account did.
    const elsewhere = await browser.newContext({
      storageState: { cookies: await theirContext.cookies(), origins: [] },
    });
    const second = await elsewhere.newPage();
    await second.goto("/tasks");
    await expectArabicTasks(second);
    await elsewhere.close();

    // And back.
    await page.getByRole("button", { name: "قائمة الحساب" }).click();
    await page.getByRole("menuitem", { name: "English" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
  } finally {
    await adminContext.close();
    await theirContext.close();
    await visitorContext.close();
  }
});
