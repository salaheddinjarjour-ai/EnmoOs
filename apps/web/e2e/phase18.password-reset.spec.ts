import { expect, test, type Page } from "@playwright/test";
import type { CreateInviteResponse } from "@enmo/shared";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { signIn } from "./helpers";

/*
 * Forgotten passwords, the whole way in the browser: someone asks from the sign-in page, an admin
 * sees it, makes the link with their own password, and the link sets a new password once. The
 * security rules themselves are the API's tests (apps/api/test/integration/password-resets.test.ts).
 */

const SUFFIX = Date.now().toString(36);
const TEAMMATE = {
  email: `forgetful-${SUFFIX}@enmo.test`,
  name: `Farah Forgetful ${SUFFIX}`,
  password: "the-old-passphrase-1",
};
const NEW_PASSWORD = "the-brand-new-passphrase";
const headers = { origin: WEB_URL };

async function addTeammate(admin: Page): Promise<void> {
  const invited = await admin.request.post(`${API_URL}/v1/invites`, {
    data: { email: TEAMMATE.email, role: "EDITOR" },
    headers,
  });
  expect(invited.status(), await invited.text()).toBe(201);
  const { token } = (await invited.json()) as CreateInviteResponse;
  const browser = admin.context().browser()!;
  const context = await browser.newContext();
  const accepted = await context.request.post(`${API_URL}/v1/invites/${token}/accept`, {
    data: { name: TEAMMATE.name, password: TEAMMATE.password },
    headers,
  });
  expect(accepted.status(), await accepted.text()).toBe(200);
  await context.close();
}

test("someone who forgot their password gets back in with an admin's one-time link", async ({
  browser,
}) => {
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  const theirContext = await browser.newContext();
  const theirs = await theirContext.newPage();
  try {
    await signIn(admin, E2E_ADMIN);
    await addTeammate(admin);

    // Asking, from the sign-in page. The answer never says whether the account exists.
    await theirs.goto("/login");
    await theirs.getByRole("link", { name: "Forgot your password?" }).click();
    // The sign-in page has an Email field too: wait for the page that asks for the link.
    await expect(theirs.getByRole("button", { name: "Ask for a link" })).toBeVisible();
    await theirs.getByLabel("Email").fill(TEAMMATE.email);
    await theirs.getByRole("button", { name: "Ask for a link" }).click();
    await expect(theirs.getByText("If that email has an account")).toBeVisible();

    // The admin sees who is waiting, and the link takes the admin's own password.
    await admin.goto("/admin/users");
    const row = admin.getByRole("row").filter({ hasText: TEAMMATE.email });
    await expect(row.getByText(/^Forgot their password/)).toBeVisible();
    await row.getByRole("button", { name: `Reset password for ${TEAMMATE.name}` }).click();
    const dialog = admin.getByRole("dialog", { name: /^Reset .+ password$/ });
    await dialog.getByLabel("Your own password").fill("not-my-password-at-all");
    await dialog.getByRole("button", { name: "Make link" }).click();
    await expect(dialog.getByText("That isn't your password")).toBeVisible();
    await dialog.getByLabel("Your own password").fill(E2E_ADMIN.password);
    await dialog.getByRole("button", { name: "Make link" }).click();
    const link = await dialog.getByLabel("Reset link").inputValue();
    expect(link).toMatch(/\/reset-password#[A-Za-z0-9_-]{43}$/);
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(row.getByText(/^Reset link works until/)).toBeVisible();

    // The link: whose account, and its secret is gone from the address at once.
    await theirs.goto(link);
    await expect(theirs.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
    await expect(theirs.getByText(TEAMMATE.email)).toBeVisible();
    await expect(theirs).toHaveURL(/\/reset-password$/);
    await theirs.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await theirs.getByLabel("Confirm new password").fill("something-else-entirely");
    await theirs.getByRole("button", { name: "Save new password" }).click();
    await expect(theirs.getByText("The passwords don't match")).toBeVisible();
    await theirs.getByLabel("Confirm new password").fill(NEW_PASSWORD);
    await theirs.getByRole("button", { name: "Save new password" }).click();
    await expect(theirs.getByRole("heading", { name: "Your password is changed" })).toBeVisible();

    // It signed nobody in; the new password does, and the link is dead.
    await theirs.getByRole("link", { name: "Sign in" }).click();
    await theirs.getByLabel("Email").fill(TEAMMATE.email);
    await theirs.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
    await theirs.getByRole("button", { name: "Sign in" }).click();
    await expect(theirs).not.toHaveURL(/\/login/);

    const late = await browser.newContext();
    const again = await late.newPage();
    await again.goto(link);
    await expect(again.getByRole("heading", { name: "This link doesn't work" })).toBeVisible();
    await late.close();
  } finally {
    await adminContext.close();
    await theirContext.close();
  }
});
