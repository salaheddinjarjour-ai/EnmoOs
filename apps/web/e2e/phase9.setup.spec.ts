import path from "node:path";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN } from "./env";
import { BRIEF_COMPOSER, signIn, toast } from "./helpers";

/*
 * A client project from a name to open (full experience plan, milestone 2): create it with a name
 * and a website, add files, read the profile the agent proposes with a source on every field,
 * answer what the material did not say, accept, and open the project. Until then the client says
 * "in setup" wherever it is listed and cannot be briefed. Mock mode throughout: the website is the
 * API's fixture (ENMO_E2E), the model MockLlm, the transcript MockTranscription.
 */

const CLIENT = "Setup Tea House";
const SITE = "https://qahwa.example/";
const FIXTURES = path.resolve(import.meta.dirname, "../../api/test/fixtures/onboarding");
const fixture = (name: string) => path.join(FIXTURES, name);

test("a client project goes from a name, through its materials and proposed profile, to open", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN);

  // Step 1: a name (and, here, the website).
  await page.goto("/home");
  await page.getByRole("link", { name: /Add (a )?client/ }).click();
  await expect(page).toHaveURL(/\/clients\/new$/);
  await expect(
    // "your first" when the roster is empty (this spec run on its own).
    page.getByRole("heading", { level: 1, name: /^Create (a|your first) client project$/ }),
  ).toBeVisible();
  const form = page.getByRole("form", { name: "New client project" });
  await form.getByLabel("Client name").fill(CLIENT);
  await form.getByLabel("Website").fill("not a link");
  await form.getByRole("button", { name: /Create client/ }).click();
  await expect(form.getByText("Use the full address, starting with https://")).toBeVisible();
  await form.getByLabel("Website").fill(SITE);
  await form.getByRole("button", { name: /Create client/ }).click();

  // Steps 2 and 3, on the client's setup page.
  await expect(page).toHaveURL(/\/clients\/[^/]+\/setup$/);
  const setupUrl = page.url();
  const clientId = setupUrl.split("/").at(-2)!;
  await expect(
    page.getByRole("heading", { level: 1, name: `Add what you know about ${CLIENT}` }),
  ).toBeVisible();
  await expect(
    page.getByRole("form", { name: "Client website" }).getByLabel("Website"),
  ).toHaveValue(SITE);
  const open = page.getByRole("region", { name: "Open the project" });
  await expect(open.getByText("Not proposed yet").or(open.getByText("Being read"))).toBeVisible();

  // In setup it says so where it is listed, and it cannot be briefed.
  await page.goto("/home");
  const project = page.getByRole("article").filter({ hasText: CLIENT });
  await expect(project.getByText("In setup")).toBeVisible();
  await expect(project.getByRole("link", { name: "Continue setup" })).toHaveAttribute(
    "href",
    `/clients/${clientId}/setup`,
  );
  await page.goto(`/brief?client=${clientId}`);
  await expect(page.getByRole("status").filter({ hasText: "still being set up" })).toBeVisible();
  await page.goto(`/clients/${clientId}`);
  await expect(page.getByRole("status").filter({ hasText: "still being set up" })).toBeVisible();
  await page.getByRole("link", { name: "Continue setup" }).click();
  await expect(page).toHaveURL(setupUrl);

  // Add the materials: five files, one of them broken.
  const onboarding = page.getByRole("region", { name: "Onboarding" });
  await onboarding
    .getByLabel("Add client files")
    .setInputFiles([
      fixture("founder-clip.mp4"),
      fixture("brand-guide.pdf"),
      fixture("products.xlsx"),
      fixture("logo.png"),
      fixture("broken.pdf"),
    ]);
  await expect(toast(page, "Files added")).toBeVisible({ timeout: 60_000 });

  // The proposal: what was read, what could not be, and a source on every field.
  const status = onboarding.getByRole("status");
  // The clip's transcript is only a sample here (no transcription service), so it isn't read.
  await expect(status).toContainText("3 files and the website", { timeout: 150_000 });
  await expect(status).toContainText("2 files unreadable");
  await expect(onboarding.getByText("from brand-guide.pdf, p. 1").first()).toBeVisible();
  await expect(onboarding.getByText(`from ${SITE}`).first()).toBeVisible();
  await expect(open.getByText("Proposed, waiting for you")).toBeVisible();
  await expect(open.getByText("3 files read, website read")).toBeVisible();
  // Nothing is kept yet, and the page says what opening now would mean.
  await expect(open.getByRole("button", { name: /Open without a profile/ })).toBeVisible();
  await expect(open.getByText("A proposed profile is waiting above.")).toBeVisible();

  // Answer what the material did not say, change one field, accept.
  const questions = onboarding.getByRole("form", { name: "Questions" });
  await questions.getByLabel(/never show/i).fill("plastic straws");
  await questions.getByRole("button", { name: "Send answers" }).click();
  await expect(toast(page, "Answers filled in")).toBeVisible();
  await onboarding.getByLabel("Brand voice, proposed").fill("Calm and plain. Our own words.");
  await onboarding.getByRole("button", { name: "Accept" }).click();
  await expect(toast(page, "Profile accepted")).toBeVisible();
  await expect(open.getByText("Accepted", { exact: true })).toBeVisible();

  // Open the project: it is ready, it shows what was accepted, and it can be briefed.
  await open.getByRole("button", { name: /^Open the project/ }).click();
  await expect(toast(page, `${CLIENT} is ready`)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}$`));
  await expect(page.getByRole("status").filter({ hasText: "still being set up" })).toHaveCount(0);
  await page
    .getByRole("tablist", { name: "Client settings" })
    .getByRole("tab", { name: "Brand voice" })
    .click();
  await expect(
    page.getByRole("tabpanel", { name: "Brand voice" }).getByLabel("Brand voice"),
  ).toHaveValue("Calm and plain. Our own words.");

  await page.goto("/home");
  await expect(
    page.getByRole("article").filter({ hasText: CLIENT }).getByText("Project open"),
  ).toBeVisible();
  await page.goto(`/brief?client=${clientId}`);
  await expect(page.getByLabel(BRIEF_COMPOSER)).toBeVisible();

  // The setup page of an open project says it is done, and leads to the project.
  await page.goto(setupUrl);
  await expect(page.getByRole("heading", { name: `${CLIENT} is set up.` })).toBeVisible();
});
