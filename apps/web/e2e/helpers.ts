import type { ClientListResponse } from "@enmo/shared";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { API_URL, WEB_URL } from "./env";

/* Small page helpers shared by the browser specs. */

export interface Credentials {
  email: string;
  password: string;
}

/** How many times signIn waits out the sign-in rate limit before giving up. */
const RATE_LIMIT_WAITS = 2;
/** How long one sign-in click may take to land on Home or on the limit. */
const SIGN_IN_TIMEOUT = 15_000;

/**
 * Signs in through the login form and waits for Home. The API allows five sign-ins
 * per email per minute (DESIGN §E) and the specs share one admin, so when earlier specs spent that
 * budget the form says when to try again: wait that long, then sign in.
 */
export async function signIn(page: Page, { email, password }: Credentials): Promise<void> {
  const limited = page.getByRole("alert").filter({ hasText: /Too many sign-in attempts/ });
  for (let waits = 0; ; waits += 1) {
    // A fresh form each time, so an earlier attempt's alert can't be mistaken for this one's.
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    const outcome = await Promise.race([
      page.waitForURL(/\/(home|welcome)$/, { timeout: SIGN_IN_TIMEOUT }).then(
        () => "signed-in" as const,
        () => null,
      ),
      limited.waitFor({ timeout: SIGN_IN_TIMEOUT }).then(
        () => "limited" as const,
        () => null,
      ),
    ]);
    if (outcome !== "limited" || waits === RATE_LIMIT_WAITS) break;
    const waitMs = (Number(/in (\d+)s/.exec(await limited.innerText())?.[1] ?? 60) + 1) * 1_000;
    // The wait is the API's, not the test's: give the test that much more time.
    test.info().setTimeout(test.info().timeout + waitMs);
    await page.waitForTimeout(waitMs);
  }
  await expect(page).toHaveURL(/\/(home|welcome)$/);
  await passWelcomePrompt(page);
}

/**
 * An account's first sign-in is met by the prompt to create a client project (first-time.spec.ts
 * covers it); the specs that only need to be signed in say "not now". The app lands on Home and
 * then moves a first-timer to the prompt, so this waits for what is drawn: Home's own title, or
 * the prompt's way out. Leaves the page on Home either way.
 */
export async function passWelcomePrompt(page: Page): Promise<void> {
  const home = page.getByRole("heading", { name: "Your work, at a glance" });
  const notNow = page.getByRole("button", { name: "Not now" });
  await expect(home.or(notNow)).toBeVisible();
  if (await notNow.isVisible()) {
    await notNow.click();
    await expect(page).toHaveURL(/\/home$/);
    await expect(home).toBeVisible();
  }
}

export function primaryNav(page: Page): Locator {
  return page.getByRole("navigation", { name: "Primary" });
}

/** Opens the account menu in the top bar (it holds Integrations and Admin under "System"). */
export async function openAccountMenu(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Account menu" }).click();
  const menu = page.getByRole("menu", { name: "Account menu" });
  await expect(menu).toBeVisible();
  return menu;
}

/** A tab panel of the client settings page, after selecting its tab. */
export async function openClientTab(page: Page, name: string): Promise<Locator> {
  await page.getByRole("tablist", { name: "Client settings" }).getByRole("tab", { name }).click();
  const panel = page.getByRole("tabpanel", { name });
  await expect(panel).toBeVisible();
  return panel;
}

/** Adds entries to a chip editor (Enter after each, like a person would). */
export async function addChips(input: Locator, entries: readonly string[]): Promise<void> {
  for (const entry of entries) {
    await input.fill(entry);
    await input.press("Enter");
  }
}

/** The composer of the Brief's "New conversation" page (NewConversation.tsx names it). */
export const BRIEF_COMPOSER = "What do you need?";

/**
 * On the Brief's "New conversation" page: chooses the client in the client bar, the one place a
 * client is chosen, and returns the composer. With a single client the Brief already works on it,
 * and choosing it again changes nothing.
 */
export async function briefFor(page: Page, client: string): Promise<Locator> {
  // The page before this one may have a client bar too (Clients): wait for the Brief itself.
  await expect(page.getByRole("heading", { level: 1, name: "New conversation" })).toBeVisible();
  await page.getByLabel("Client", { exact: true }).selectOption({ label: client });
  const composer = page.getByLabel(BRIEF_COMPOSER);
  await expect(composer).toBeVisible();
  return composer;
}

export function toast(page: Page, text: string | RegExp): Locator {
  return page.getByRole("region", { name: "Notifications" }).getByText(text);
}

/** The id of the client of that name, through the API (the client must exist). */
export async function clientIdNamed(page: Page, name: string): Promise<string> {
  const response = await page.request.get(`${API_URL}/v1/clients`);
  expect(response.ok(), `GET /clients → ${response.status()}`).toBe(true);
  const { items } = (await response.json()) as ClientListResponse;
  const client = items.find((candidate) => candidate.name === name);
  expect(client, `no client named ${name}`).toBeDefined();
  return client!.id;
}

/**
 * Turns the client's "Approve each publishing time first" off (milestone 7; on for every new
 * client), so an approved post is scheduled at the Publisher's own time at once, as it was before.
 */
export async function scheduleAtOnce(page: Page, clientId: string): Promise<void> {
  const response = await page.request.patch(`${API_URL}/v1/clients/${clientId}`, {
    data: { scheduleApproval: false },
    headers: { origin: WEB_URL },
  });
  expect(response.ok(), await response.text()).toBe(true);
}
