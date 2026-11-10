import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN } from "./env";
import { openClientTab, primaryNav, signIn, toast } from "./helpers";

/*
 * Client onboarding (roadmap item 2): a client created with a website and files gets a proposed
 * profile, every field tagged with its source; a file that cannot be read is listed; the one
 * question left is answered and fills its field; the person edits one field and accepts. Files
 * added later propose an update that keeps the edited field. Mock mode throughout: the website is
 * the API's fixture (ENMO_E2E), the model MockLlm, the transcript MockTranscription.
 */

test.describe.configure({ mode: "serial" });

const CLIENT = "Qahwa Onboarding";
const SITE = "https://qahwa.example/";
const FIXTURES = path.resolve(import.meta.dirname, "../../api/test/fixtures/onboarding");
const fixture = (name: string) => path.join(FIXTURES, name);

const shared: { clientPath?: string } = {};

async function onboardingRegion(page: Page) {
  const panel = await openClientTab(page, "Profile");
  const region = panel.getByRole("region", { name: "Onboarding" });
  await expect(region).toBeVisible();
  return region;
}

test("a client created with a URL and files gets a proposed profile, each field with its source", async ({
  page,
}) => {
  await signIn(page, E2E_ADMIN);
  await primaryNav(page).getByRole("link", { name: "Clients" }).click();
  await page.getByRole("button", { name: "New client" }).click();
  const dialog = page.getByRole("dialog", { name: "New client" });
  await dialog.getByLabel("Name").fill(CLIENT);
  await dialog.getByLabel("Website").fill(SITE);
  await dialog
    .getByLabel("Client files")
    .setInputFiles([
      fixture("founder-clip.mp4"),
      fixture("brand-guide.pdf"),
      fixture("products.xlsx"),
      fixture("logo.png"),
      fixture("broken.pdf"),
    ]);
  const picked = dialog.getByRole("list", { name: "Files to upload" });
  await expect(picked.getByRole("listitem")).toHaveCount(5);
  await dialog.getByRole("button", { name: "Create client" }).click();
  // The files go to the shelf before the dialog closes.
  await expect(toast(page, `${CLIENT} added`)).toBeVisible({ timeout: 60_000 });

  // The new client's page opens.
  await expect(page).toHaveURL(/\/clients\/[^/]+$/);
  shared.clientPath = new URL(page.url()).pathname;

  const region = await onboardingRegion(page);
  // Three files read, the website too. The broken one is listed, not skipped, and so is the
  // clip: with no transcription service here its transcript is only a sample.
  const status = region.getByRole("status");
  await expect(status).toContainText("3 files and the website", { timeout: 120_000 });
  await expect(status).toContainText("2 files unreadable");

  // Every field names where it came from: a page of the guide, the site, the picture.
  await expect(region.getByText("from brand-guide.pdf, p. 1").first()).toBeVisible();
  await expect(region.getByText("from brand-guide.pdf, p. 2").first()).toBeVisible();
  await expect(region.getByText(`from ${SITE}`).first()).toBeVisible();
  await expect(region.getByText("from logo.png").first()).toBeVisible();
  await expect(region.getByLabel("Brand voice, proposed")).toHaveValue(/Warm and short/);

  // The details list what was read and what could not be.
  await region.getByText(/^Details · \d+ sources$/).click();
  const sources = region.getByRole("list", { name: "Sources" });
  await expect(sources.getByRole("listitem").filter({ hasText: "broken.pdf" })).toContainText(
    "Unreadable",
  );
  await expect(sources.getByRole("listitem").filter({ hasText: "brand-guide.pdf" })).toContainText(
    "Read",
  );
  await expect(sources.getByRole("listitem").filter({ hasText: "founder-clip.mp4" })).toContainText(
    "Sample text",
  );

  // One message of questions for what the material does not say; the answer fills the field.
  const questions = region.getByRole("form", { name: "Questions" });
  await expect(questions).toBeVisible();
  const asked = questions.getByRole("textbox");
  await expect(asked.first()).toBeVisible();
  expect(await asked.count()).toBeLessThanOrEqual(5);
  await questions.getByLabel(/never show/i).fill("plastic straws, competitor cups");
  await questions.getByRole("button", { name: "Send answers" }).click();
  await expect(toast(page, "Answers filled in")).toBeVisible();
  await expect(region.getByText("from your answer").first()).toBeVisible();

  // Edit one field, then accept.
  const voice = region.getByLabel("Brand voice, proposed");
  await voice.fill("Warm and short. Our own words.");
  await region.getByRole("button", { name: "Accept" }).click();
  await expect(toast(page, "Profile accepted")).toBeVisible();
  await expect(status).toContainText("Accepted");

  const brand = await openClientTab(page, "Brand voice");
  await expect(brand.getByLabel("Brand voice")).toHaveValue("Warm and short. Our own words.");
});

test("files added later propose an update and never change the field the person edited", async ({
  page,
}) => {
  await signIn(page, E2E_ADMIN);
  await page.goto(shared.clientPath!);
  const region = await onboardingRegion(page);
  await region.getByLabel("Add client files").setInputFiles([fixture("notes.txt")]);
  await expect(toast(page, "Files added")).toBeVisible();

  const status = region.getByRole("status");
  await expect(status).toContainText("4 files and the website", { timeout: 120_000 });
  // The voice the person wrote is kept; the notes propose new keywords, not pre-ticked.
  await expect(region.getByText(/Kept · Set by/)).toBeVisible();
  await expect(region.getByLabel("Brand voice, proposed")).toHaveCount(0);
  await expect(region.getByText("from notes.txt, p. 1").first()).toBeVisible();
  const keywords = region.getByRole("checkbox", { name: "Style keywords" });
  await expect(keywords).not.toBeChecked();
  await keywords.check();
  await region.getByRole("button", { name: "Accept" }).click();
  await expect(toast(page, "Profile accepted")).toBeVisible();

  const brand = await openClientTab(page, "Brand voice");
  await expect(brand.getByLabel("Brand voice")).toHaveValue("Warm and short. Our own words.");
});
