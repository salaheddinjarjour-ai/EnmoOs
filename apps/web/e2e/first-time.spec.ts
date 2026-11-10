import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN } from "./env";
import { primaryNav, signIn } from "./helpers";

/*
 * The bar for this product: someone who has never seen it, 15 years old, gets something useful
 * without reading anything first. The first sign-in asks for a client project (and takes "not now"
 * for an answer); after that, signing in lands on Home; the eight main places are written out
 * across the top at every width; the tools for the place they are in sit on the right; and Brief
 * starts the sentence for them.
 */

const MAIN_TABS = ["Home", "Brief", "EnmoLab", "Tasks", "Calendar", "Results", "Clients"] as const;

async function expectMainTabs(page: Page): Promise<void> {
  const nav = primaryNav(page);
  for (const name of MAIN_TABS) {
    await expect(nav.getByRole("link", { name, exact: true })).toBeAttached();
  }
  await expect(nav.getByRole("button", { name: "More" })).toBeAttached();
}

test("a first sign-in is asked for a client project once, then lands on Home with every main place in reach", async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    // By hand, not through signIn(): that helper says "not now" for the specs that don't care.
    await page.goto("/login?next=%2Fcalendar%3Fmonth%3D2027-03");
    await page.getByLabel("Email").fill(E2E_ADMIN.email);
    await page.getByLabel("Password", { exact: true }).fill(E2E_ADMIN.password);
    await page.getByRole("button", { name: "Sign in" }).click();

    // Wherever the person was going, the prompt comes first and keeps the way there.
    await expect(page).toHaveURL(/\/welcome\?next=%2Fcalendar%3Fmonth%3D2027-03$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Create your first client project" }),
    ).toBeVisible();
    await expect(page.getByText("Welcome to ENMO OS")).toBeVisible();
    const form = page.getByRole("form", { name: "New client project" });
    await expect(form.getByLabel("Client name")).toBeFocused();
    const next = page.getByRole("complementary", { name: "What happens next" });
    for (const step of ["Create the project", "Add materials", "Review the profile"]) {
      await expect(next.getByText(step)).toBeVisible();
    }

    // A name is the one thing asked for.
    await form.getByRole("button", { name: /Create client/ }).click();
    await expect(form.getByText("Give the client a name")).toBeVisible();
    await expect(page).toHaveURL(/\/welcome/);

    // Leaving for another page brings the prompt back until it is answered.
    await page.goto("/lab");
    await expect(page).toHaveURL(/\/welcome\?next=%2Flab$/);

    // "Not now" is an answer: it goes where the person was going, and the prompt is not shown again.
    await page.goto("/welcome?next=%2Fcalendar%3Fmonth%3D2027-03");
    // If the answer cannot be recorded the page says so and stays, rather than leave and be sent
    // straight back here.
    await page.route(
      "**/v1/auth/welcomed",
      (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }),
      { times: 1 },
    );
    await page.getByRole("button", { name: "Not now" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "could not be saved" })).toBeVisible();
    await expect(page).toHaveURL(/\/welcome\?next=/);
    await page.getByRole("button", { name: "Not now" }).click();
    await expect(page).toHaveURL(/\/calendar\?month=2027-03$/);
    await page.goto("/home");
    await expect(page).toHaveURL(/\/home$/);
    await expect(page.getByRole("heading", { name: "Your work, at a glance" })).toBeVisible();

    // Eight places with their names written out; Home is the one that is lit.
    const nav = primaryNav(page);
    await expectMainTabs(page);
    for (const name of MAIN_TABS) {
      await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    }
    await expect(nav.getByRole("link", { name: "Home", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );

    // More holds the screens about the workspace itself, and Escape puts it away.
    await nav.getByRole("button", { name: "More" }).click();
    await expect(nav.getByRole("link", { name: "The Team" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(nav.getByRole("link", { name: "The Team" })).toHaveCount(0);

    // The right rail carries the tools of the place: Home's are Home and Overview, and Help.
    const homeTools = page.getByRole("navigation", { name: "Home tools" });
    await expect(homeTools.getByRole("link", { name: "Home" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await homeTools.getByRole("link", { name: "Overview" }).click();
    await expect(page).toHaveURL(/\/command$/);
    await expect(nav.getByRole("link", { name: "Home", exact: true })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await page.getByRole("button", { name: "Help" }).click();
    await expect(page.getByRole("dialog", { name: "How ENMO OS works" })).toBeVisible();
    await page.keyboard.press("Escape");

    // Brief starts a conversation for a client. With no client yet it says so in plain words and
    // leads to making one, and its tools are in reach. (phase10.conversations covers the three
    // starters, and a logo asked for in words, once there is a client.)
    await nav.getByRole("link", { name: "Brief", exact: true }).click();
    await expect(page).toHaveURL(/\/brief$/);
    await expect(page.getByRole("heading", { level: 1, name: "New conversation" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "No clients yet." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create a client project" })).toHaveAttribute(
      "href",
      "/clients/new",
    );
    const briefTools = page.getByRole("navigation", { name: "Brief tools" });
    for (const name of ["Chat", "Brainstorm", "Logo ideas"]) {
      await expect(briefTools.getByRole("link", { name, exact: true })).toBeVisible();
    }

    // A logo idea needs no client: its page is one of Brief's tools.
    await briefTools.getByRole("link", { name: "Logo ideas", exact: true }).click();
    await expect(page).toHaveURL(/\/logo$/);
    await expect(page.getByRole("heading", { name: "Logo ideas" })).toBeVisible();
    await expect(briefTools.getByRole("link", { name: "Logo ideas" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    // EnmoLab's tools include the approvals queue.
    await nav.getByRole("link", { name: "EnmoLab", exact: true }).click();
    const labTools = page.getByRole("navigation", { name: "EnmoLab tools" });
    await labTools.getByRole("link", { name: "Approvals" }).click();
    await expect(page).toHaveURL(/\/approvals$/);
    await expect(page.getByRole("heading", { name: "Approvals", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "EnmoLab", exact: true })).toHaveAttribute(
      "aria-current",
      "true",
    );
  } finally {
    await context.close();
  }
});

test("on a phone the main places stay in one row with their names, and the tools stay on the right", async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  try {
    await signIn(page, E2E_ADMIN);
    await expect(page).toHaveURL(/\/home$/);

    // No menu button: the places are a row that scrolls sideways.
    await expect(page.getByRole("button", { name: "Open menu" })).toHaveCount(0);
    await expectMainTabs(page);
    const nav = primaryNav(page);
    await expect(nav.getByRole("link", { name: "Home", exact: true })).toBeInViewport();

    // Opened by its address, a place off the edge of the row is scrolled into view and lit.
    const clients = nav.getByRole("link", { name: "Clients", exact: true });
    await expect(clients).not.toBeInViewport({ ratio: 1 });
    await page.goto("/clients");
    await expect(clients).toHaveAttribute("aria-current", "page");
    await expect(clients).toBeInViewport({ ratio: 1 });

    // More opens fully inside the window, though the row it sits in scrolls.
    const more = nav.getByRole("button", { name: "More" });
    await more.scrollIntoViewIfNeeded();
    await more.click();
    const team = nav.getByRole("link", { name: "The Team" });
    await expect(team).toBeInViewport({ ratio: 1 });
    await team.click();
    await expect(page).toHaveURL(/\/team$/);

    // The tools rail is there, named, with targets a thumb can hit, and the page does not scroll
    // sideways.
    await nav.getByRole("link", { name: "Home", exact: true }).scrollIntoViewIfNeeded();
    await nav.getByRole("link", { name: "Home", exact: true }).click();
    const overview = page
      .getByRole("navigation", { name: "Home tools" })
      .getByRole("link", { name: "Overview" });
    await expect(overview).toBeInViewport({ ratio: 1 });
    const box = await overview.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    // No main screen scrolls sideways at this width.
    for (const path of [
      "/home",
      "/brief",
      "/lab",
      "/approvals",
      "/calendar",
      "/results",
      "/clients",
      "/command",
      "/brainstorm",
      "/logo",
      "/team",
    ]) {
      await page.goto(path);
      await expect(primaryNav(page)).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${path} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(0);
    }
    await page.goto("/home");

    await page.screenshot({ path: "/tmp/full-m1-phone-home.png" });
  } finally {
    await context.close();
  }
});
