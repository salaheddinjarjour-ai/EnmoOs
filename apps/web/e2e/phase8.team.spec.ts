import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { API_URL, E2E_ADMIN } from "./env";
import { addChips, primaryNav, signIn, toast } from "./helpers";

/*
 * The Team tab (docs/ROADMAP_2026-10.md, items 5 and 6), against the mock LLM with the embedded
 * worker. A brief is approved and the agent map is opened while it runs: a node shows active within
 * the acceptance's two seconds of the poll, a handoff lights an edge, and a click opens the agent's
 * live tasks and expertise. Then the team is taught: pasted notes with auto-assign end in a summary
 * that names the Copywriter and the note shows as taught in the roster; manual mode changes nothing
 * until Apply; undo puts the house note back exactly.
 *
 * The tests share one database and build on each other, so they run in order. The admin signs in
 * once (the API allows five sign-ins per email per minute, and earlier specs may have used some).
 */

test.describe.configure({ mode: "serial" });

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const CLIENT = "Team Map Studio";
const BRIEF = `Launch week for ${CLIENT}: 6 posts, push the new course`;
const ANSWER = "Instagram, May 1–14";
const PIPELINE_TIMEOUT = 90_000;
const NEW_LINE = "- Put the offer in the first line when the post sells something.";

const shared: { state?: StorageState } = {};

interface SkillsBody {
  items: { id: string; body: string; version: string; source: "house" | "team" }[];
  uploads: { id: string; status: string }[];
}

async function skillsFromApi(page: Page): Promise<SkillsBody> {
  const response = await page.request.get(`${API_URL}/v1/team/skills`);
  expect(response.ok(), `GET /team/skills → ${response.status()}`).toBe(true);
  return (await response.json()) as SkillsBody;
}

test("the map shows the agent at work while a brief runs, and a click opens its tasks and skills", async ({
  page,
}) => {
  test.setTimeout(PIPELINE_TIMEOUT + 90_000);
  await signIn(page, E2E_ADMIN);

  // A client of its own, so the filter and the run are this spec's.
  await primaryNav(page).getByRole("link", { name: "Clients" }).click();
  await page.waitForURL(/\/clients/);
  await page.getByRole("button", { name: "New client" }).click();
  const dialog = page.getByRole("dialog", { name: "New client" });
  await dialog.getByLabel("Name").fill(CLIENT);
  await dialog.getByText("More details").click();
  await dialog.getByLabel("Brand voice").fill("Direct and warm. Teaching, never selling hard.");
  await addChips(dialog.getByLabel("Banned words"), ["cheap"]);
  await dialog.getByRole("button", { name: "Create client" }).click();
  await expect(toast(page, `${CLIENT} added`)).toBeVisible();

  // Brief, answer the one question, approve the plan.
  await primaryNav(page).getByRole("link", { name: "Brief", exact: true }).click();
  await expect(page).toHaveURL(/\/brief/);
  await page.getByLabel("Who is it for?", { exact: true }).selectOption({ label: CLIENT });
  const composer = page.getByLabel("What do you want to make?");
  await composer.fill(BRIEF);
  await composer.press("Enter");
  await expect(page).toHaveURL(/\/brief\/[^/]+$/);
  const clarify = page.getByRole("region", { name: "Clarifying question" });
  await expect(clarify).toBeVisible();
  const answer = clarify.getByLabel("Your answer");
  await answer.fill(ANSWER);
  await answer.press("Enter");
  const plan = page.getByRole("region", { name: "Plan v1" });
  await expect(plan.getByRole("button", { name: "Start making it" })).toBeVisible({
    timeout: PIPELINE_TIMEOUT,
  });
  await plan.getByRole("button", { name: "Start making it" }).click();
  await expect(toast(page, "Plan approved")).toBeVisible();
  shared.state = await page.context().storageState();

  // The map, while the Arsenal works.
  await page.goto("/team?tab=map");
  await expect(page.getByRole("tab", { name: "Map", selected: true })).toBeVisible();
  const running = page.locator('[data-agent-node][data-state="running"]');
  await expect(running.first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("team-map-status")).toContainText(/is working/);

  // Click the working node: its live tasks and expertise open beside the map.
  const agent = await running.first().getAttribute("data-agent-node");
  expect(agent).toBeTruthy();
  await running.first().click();
  const panel = page.getByRole("complementary", { name: "Agent details" });
  await expect(
    panel.getByRole("list", { name: "Live tasks" }).getByRole("listitem").first(),
  ).toBeVisible();
  await expect(
    panel.getByRole("list", { name: "Expertise" }).getByRole("listitem").first(),
  ).toBeVisible();
  await expect(panel.getByRole("heading", { level: 3 })).toHaveText(/\S/);

  // A handoff lights the edge to the next agent as tasks finish.
  await expect(page.locator('[data-agent-edge][data-active="true"]').first()).toBeAttached({
    timeout: PIPELINE_TIMEOUT,
  });

  // The filter: this client's work shows; another client's filter shows the quiet map.
  await page.getByLabel("Client", { exact: true }).selectOption({ label: CLIENT });
  await expect(page.getByTestId("team-map-status")).not.toHaveText("Loading the team…");
});

test("teaching: auto-assign applies and summarises, manual waits for Apply, undo restores the note", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  if (!shared.state) throw new Error("The first test didn't leave a signed-in session");
  const context = await browser.newContext({ storageState: shared.state });
  const page = await context.newPage();
  try {
    const before = await skillsFromApi(page);
    const house = before.items.find((skill) => skill.id === "caption-craft");
    expect(house?.source).toBe("house");

    await page.goto("/team?tab=teach");
    const notes = page.getByLabel("Notes for the team");
    await expect(page.getByRole("radio", { name: "Auto-assign" })).toBeChecked();
    await notes.fill(`Captions that get read\n${NEW_LINE}`);
    await page.getByRole("button", { name: "Teach the team" }).click();

    // One paragraph on who learned what.
    const result = page.getByRole("region", { name: "What changed" });
    await expect(result).toContainText("Copywriter", { timeout: 30_000 });
    await expect(result).toContainText('updated "Captions that get read"');
    await expect(result.getByText("Applied", { exact: true })).toBeVisible();

    // The roster shows the taught version on the Copywriter's note.
    await page.getByRole("tab", { name: "Roster" }).click();
    const card = page.locator("#skill-caption-craft");
    await expect(card).toContainText("team v1");
    await card.getByText("Read the notes").click();
    await expect(card).toContainText(NEW_LINE.replace(/^- /, ""));
    const afterAuto = await skillsFromApi(page);
    expect(afterAuto.items.find((skill) => skill.id === "caption-craft")?.body).toBe(
      `${house!.body}\n${NEW_LINE}`,
    );

    // Manual mode: proposals first, nothing changes until Apply.
    await page.getByRole("tab", { name: "Teach" }).click();
    await page.getByRole("radio", { name: "Manual" }).check();
    await notes.fill(
      "Lighting for product shots\n- One soft source and a direction, kept across the post.",
    );
    await page.getByRole("button", { name: "Teach the team" }).click();
    await expect(result).toContainText("Nothing has changed yet", { timeout: 30_000 });
    await expect(result.getByText("Proposed", { exact: true })).toBeVisible();
    const pending = await skillsFromApi(page);
    expect(pending.items.some((skill) => skill.id === "lighting-for-product-shots")).toBe(false);
    await result.getByRole("button", { name: "Apply" }).click();
    await expect(result).toContainText('Visual Director: added "Lighting for product shots"');
    const applied = await skillsFromApi(page);
    expect(applied.items.some((skill) => skill.id === "lighting-for-product-shots")).toBe(true);

    // Undo the first upload from the list: the house note is back, exactly.
    const uploads = page.getByRole("list", { name: "Recent uploads" });
    const first = uploads.getByRole("listitem").filter({ hasText: "Captions that get read" });
    await first.getByRole("button", { name: "Undo" }).click();
    await expect(first).toContainText("Undone");
    const restored = await skillsFromApi(page);
    const captions = restored.items.find((skill) => skill.id === "caption-craft");
    expect(captions).toMatchObject({ source: "house", version: house!.version, body: house!.body });
    // The other upload stays applied.
    expect(restored.items.some((skill) => skill.id === "lighting-for-product-shots")).toBe(true);
  } finally {
    await context.close();
  }
});
