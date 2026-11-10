import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { API_URL, E2E_ADMIN, PIPELINE_ACTIONS } from "./env";
import {
  addChips,
  briefFor,
  clientIdNamed,
  primaryNav,
  scheduleAtOnce,
  signIn,
  toast,
} from "./helpers";

/*
 * Phase 2 exit (DESIGN "Phase 2 — First words"): brief → caption drafts → approve in the UI,
 * against the mock LLM with the embedded worker (see playwright.config.ts). The copy story is told
 * here; the Visual Director's shots that the Phase 3 pipeline adds are covered by phase3.spec.ts. The admin briefs
 * a new client's Ramadan campaign in chat; the Manager asks exactly one consolidated question,
 * then proposes a plan, and nothing is generated until a human approves it. A change request on
 * the plan comes back as version 2 quoting the note verbatim. Approving it drafts twelve posts
 * with live progress over SSE; p2 is approved on its own; a Request Changes on p3 reaches the
 * Copywriter word for word and opens approval round 2; a copy edit with a banned word is flagged
 * inline and refused by the API; the Command Center boards the posts in the Approval and Scheduled
 * columns; then one logged approve-all approves the other eleven, and the board moves them on.
 *
 * The tests share one database and build on each other, so they run in order. The admin signs in
 * once (the API allows five sign-ins per email per minute, and phase1 may have used four).
 */

test.describe.configure({ mode: "serial" });

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const CLIENT = "Bayt Coffee Roasters";
const BRIEF = "Ramadan campaign for the coffee client — 12 posts, push the iced line";
const ANSWER = "Instagram and TikTok, March 1–30";
const PLAN_FEEDBACK = "Keep all 12, but open the month with the reels.";
const POST_FEEDBACK = "Lead with the iced cardamom latte, and land the hook in under two seconds.";
/** The pipeline runs 24+ agent calls; the mock is quick, but CI machines aren't always. */
const PIPELINE_TIMEOUT = 60_000;

const shared: { state?: StorageState; campaignPath?: string } = {};

async function openCampaign(browser: {
  newContext(options: { storageState: StorageState }): Promise<BrowserContext>;
}): Promise<{ context: BrowserContext; page: Page }> {
  if (!shared.state || !shared.campaignPath) {
    throw new Error("An earlier test didn't leave a signed-in session and a campaign");
  }
  const context = await browser.newContext({ storageState: shared.state });
  const page = await context.newPage();
  await page.goto(shared.campaignPath);
  await expect(page.getByRole("list", { name: "Conversation" })).toBeVisible();
  return { context, page };
}

function postCard(page: Page, ref: string): Locator {
  return page.getByRole("article", { name: `Post ${ref}`, exact: true });
}

function campaignId(page: Page): string {
  const id = /\/brief\/([^/?#]+)/.exec(page.url())?.[1];
  if (!id) throw new Error(`Not on a campaign thread: ${page.url()}`);
  return decodeURIComponent(id);
}

test("a brief gets one consolidated question, and the answer a plan before any spend", async ({
  page,
}) => {
  await signIn(page, E2E_ADMIN);

  // A client to brief for, with a word the Arsenal must never use.
  await primaryNav(page).getByRole("link", { name: "Clients" }).click();
  await page.waitForURL(/\/clients/);
  await page.getByRole("button", { name: "New client" }).click();
  const dialog = page.getByRole("dialog", { name: "New client" });
  await dialog.getByLabel("Name").fill(CLIENT);
  await dialog.getByText("More details").click();
  await dialog.getByLabel("Brand voice").fill("Unhurried and warm. Coffee as a ritual.");
  await addChips(dialog.getByLabel("Banned words"), ["cheap"]);
  await dialog.getByRole("button", { name: "Create client" }).click();
  await expect(toast(page, `${CLIENT} added`)).toBeVisible();
  // The new client's page opens.
  await expect(page).toHaveURL(/\/clients\/[^/?]+$/);
  // This spec tests the Publisher's own scheduling: the time is scheduled at once.
  await scheduleAtOnce(page, await clientIdNamed(page, CLIENT));

  // The Brief, for the client chosen in the client bar: it has no conversation yet.
  await primaryNav(page).getByRole("link", { name: "Brief", exact: true }).click();
  // It keeps the client whose page was open.
  await expect(page).toHaveURL(/\/brief\?client=[^&]+$/);
  const composer = await briefFor(page, CLIENT);
  await expect(
    page.getByRole("navigation", { name: "Conversations" }).getByText("No conversations yet."),
  ).toBeVisible();
  await composer.fill(BRIEF);
  await composer.press("Enter");

  await expect(page).toHaveURL(/\/brief\/[^/]+$/);
  shared.campaignPath = new URL(page.url()).pathname;
  const conversation = page.getByRole("list", { name: "Conversation" });
  await expect(conversation.getByText(BRIEF)).toBeVisible();

  // Exactly one clarifying question, naming what's missing.
  const clarify = page.getByRole("region", { name: "Clarifying question" });
  await expect(clarify).toBeVisible();
  await expect(clarify).toContainText("Ramadan");
  const missing = clarify.getByRole("list", { name: "Missing from the brief" });
  await expect(missing.getByRole("listitem")).toHaveText(["Platforms", "Dates"]);
  await expect(clarify).toContainText(CLIENT);

  const answer = clarify.getByLabel("Your answer");
  await answer.fill(ANSWER);
  await answer.press("Enter");
  await expect(conversation.getByText(ANSWER)).toBeVisible();

  // The brief is locked (gaps filled as written assumptions, never a second question)…
  const brief = page.getByRole("region", { name: "Brief", exact: true });
  await expect(brief).toContainText("12 posts");
  await expect(brief.getByRole("list", { name: "Platforms" }).getByRole("listitem")).toHaveText([
    "Instagram",
    "TikTok",
  ]);
  await expect(clarify).toContainText("Answered");
  await expect(page.getByRole("region", { name: "Clarifying question" })).toHaveCount(1);

  // …and the plan arrives: summary, twelve posts, and the estimate against today's budget.
  const plan = page.getByRole("region", { name: "Plan v1" });
  await expect(plan).toContainText("Awaiting approval", { timeout: PIPELINE_TIMEOUT });
  // One row per planned post (each row nests its own platform list).
  await expect(
    plan.getByRole("list", { name: "Planned posts" }).locator(":scope > li"),
  ).toHaveCount(12);
  await expect(plan).toContainText("Estimate");
  await expect(
    plan.getByRole("meter", { name: "Today's token budget with this plan" }),
  ).toBeVisible();
  await expect(plan.getByRole("button", { name: "Start making it" })).toBeVisible();

  // No generation spend before approval: no agent tasks exist, no progress shows.
  const tasks = await page.request.get(`${API_URL}/v1/campaigns/${campaignId(page)}/tasks`);
  expect(tasks.ok()).toBe(true);
  expect(((await tasks.json()) as { items: unknown[] }).items).toEqual([]);
  await expect(page.getByRole("region", { name: "Live progress" })).toHaveCount(0);

  // While the plan waits, the composer asks the Manager for changes rather than chatting.
  await expect(page.getByLabel("Message the Manager")).toHaveAttribute(
    "placeholder",
    /change in the plan/,
  );

  shared.state = await page.context().storageState();
});

test("a change request re-plans verbatim; approving starts the Arsenal with live progress", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { context, page } = await openCampaign(browser);
  try {
    const v1 = page.getByRole("region", { name: "Plan v1" });
    await v1.getByRole("button", { name: "Request changes" }).click();
    await v1.getByLabel("What should change in the plan?").fill(PLAN_FEEDBACK);
    await v1.getByRole("button", { name: "Send to the Manager" }).click();
    await expect(toast(page, "Sent to the Manager")).toBeVisible();

    const v2 = page.getByRole("region", { name: "Plan v2" });
    await expect(v2).toContainText("You asked", { timeout: PIPELINE_TIMEOUT });
    await expect(v2).toContainText(PLAN_FEEDBACK);
    await expect(v1).toContainText("Superseded");
    await expect(v1.getByRole("button", { name: "Start making it" })).toHaveCount(0);

    await v2.getByRole("button", { name: "Start making it" }).click();
    await expect(toast(page, "Plan approved")).toBeVisible();
    await expect(v2).toContainText("Approved");

    // Live over SSE, no reload: one line for the team, who did what on request, then the report.
    await expect(page.getByText(/^The team /).first()).toBeVisible({ timeout: PIPELINE_TIMEOUT });
    const signOff = page.getByText("Copywriter ✓ 12/12 — copy drafted.");
    await expect(signOff).toBeAttached({ timeout: PIPELINE_TIMEOUT });
    await expect(signOff).toBeHidden();
    const team = page.locator('li[data-kind="TEAM"]', { has: signOff });
    await team.locator("summary").click();
    await expect(signOff).toBeVisible();
    await expect(page.getByText("Done: all 12 posts are ready for you.")).toBeVisible({
      timeout: PIPELINE_TIMEOUT,
    });

    const cards = page
      .getByRole("list", { name: "Posts for approval" })
      .getByRole("article", { name: /^Post p\d+$/ });
    await expect(cards).toHaveCount(12);
    for (const card of await cards.all()) {
      await expect(card).toContainText("Waiting for approval");
      await expect(card.getByRole("button", { name: "Approve" })).toBeVisible();
    }
    await expect(page.getByRole("button", { name: "Approve all 12" })).toBeVisible();
    // Production has started: the composer stays open for talking to the Manager.
    await expect(page.getByLabel("Message the Manager")).toBeEnabled();
    await page.getByLabel("Message the Manager").fill("how is it going?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(/of \d+ posts are waiting for approval/)).toBeVisible();
  } finally {
    await context.close();
  }
});

test("a progress row opens what the agent thought and wrote, attempt by attempt", async ({
  browser,
}) => {
  const { context, page } = await openCampaign(browser);
  try {
    await page.getByText(/^The team is done/).click();
    const progress = page.getByRole("region", { name: "Live progress" });
    await progress.getByRole("button", { name: /^Copywriter: 12 of 12 done/ }).click();

    const drawer = page.getByRole("dialog", { name: "Copywriter" });
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText("12 done");
    const work = drawer.getByRole("navigation", { name: "This agent's work" });
    await expect(work.getByRole("button")).toHaveCount(12);

    await work.getByRole("button", { name: /p3.*Writing the copy/ }).click();
    await expect(drawer.getByRole("heading", { name: "Writing the copy" })).toBeVisible();
    // The mock's stand-in for Claude's summarized thinking, stored with the attempt.
    await expect(drawer).toContainText("Writing p3, a");
    // A finished reply reads as labelled fields, not raw JSON.
    await expect(drawer.getByText("caption", { exact: true }).first()).toBeVisible();
    await expect(drawer.getByText("hashtags", { exact: true })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();

    // The Manager's row shows its checks the same way.
    await progress.getByRole("button", { name: /^Manager:/ }).click();
    const manager = page.getByRole("dialog", { name: "Manager" });
    await expect(manager.getByRole("navigation", { name: "This agent's work" })).toContainText(
      "Checking the post",
    );
    await page.keyboard.press("Escape");
  } finally {
    await context.close();
  }
});

test("one post is approved on its own; Request Changes reaches the Copywriter verbatim and opens round 2; banned words are refused", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { context, page } = await openCampaign(browser);
  try {
    // Approve one: the card goes green at once and leaves the approve-all count.
    const p2 = postCard(page, "p2");
    await p2.getByRole("button", { name: "Approve" }).click();
    await expect(toast(page, "p2 approved")).toBeVisible();
    await expect(p2).toContainText("Scheduled");
    await expect(p2.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Approve all 11" })).toBeVisible();

    const p3 = postCard(page, "p3");
    await p3.getByRole("button", { name: "Request changes" }).click();
    const dialog = page.getByRole("dialog", { name: "Request changes to p3" });
    await dialog.getByLabel("What should change?").fill(POST_FEEDBACK);
    // Copy is the default target. The Visual Director is in the pipeline (write,direct,qa), so
    // Visual and Both are offered too; a pipeline without it (E2E_PIPELINE_ACTIONS=write,qa)
    // offers Copy only.
    await expect(dialog.getByRole("radio", { name: "Copy" })).toBeChecked();
    const withVisuals = PIPELINE_ACTIONS.split(",").includes("direct");
    for (const target of ["Visual", "Both"]) {
      const radio = dialog.getByRole("radio", { name: target });
      await (withVisuals ? expect(radio).toBeEnabled() : expect(radio).toBeDisabled());
    }
    await dialog.getByRole("button", { name: "Request changes" }).click();
    await expect(toast(page, "Changes requested on p3")).toBeVisible();

    // The revision comes back through QA as a new card, quoting the note word for word.
    await expect(page.getByText(/Done: p\d+ is ready for you\./)).toBeVisible({
      timeout: PIPELINE_TIMEOUT,
    });
    await expect(p3).toHaveCount(1);
    await expect(p3).toContainText(POST_FEEDBACK);
    await expect(p3).toContainText("Version 2");
    await expect(page.getByRole("article", { name: "Thumbnail of p3" })).toBeVisible();

    // A human edit with a banned word is flagged as typed, and the API refuses it.
    const p1 = postCard(page, "p1");
    await p1.getByRole("button", { name: "Edit" }).click();
    const drawer = page.getByRole("dialog", { name: /p1/ });
    const caption = drawer.getByLabel("Caption", { exact: true });
    await caption.fill("Cheap thrills are over. This is the iced line.");
    // The edit carries into each platform caption that followed the main one, so the word is
    // flagged there too.
    await expect(drawer.getByText("Banned word: “Cheap”").first()).toBeVisible();
    await drawer.getByRole("button", { name: "Save copy" }).click();
    await expect(drawer.getByRole("alert")).toContainText("The API refused the copy");

    await caption.fill("Poured slow over ice, for Ramadan nights.");
    await expect(drawer.getByText(/Banned word/)).toHaveCount(0);
    await drawer.getByRole("button", { name: "Save copy" }).click();
    await expect(toast(page, "p1 copy saved")).toBeVisible();
    await expect(drawer).toContainText("Poured slow over ice, for Ramadan nights.");
    await drawer.getByRole("button", { name: "Close" }).click();
    await expect(p1).toContainText("Version 2");
  } finally {
    await context.close();
  }
});

test("the Command Center boards the posts waiting for approval and the one approved", async ({
  browser,
}) => {
  const { context, page } = await openCampaign(browser);
  try {
    await page.goto("/command");
    await page.getByRole("tablist", { name: "Clients" }).getByRole("tab", { name: CLIENT }).click();
    const panel = page.getByRole("tabpanel", { name: CLIENT });
    // The pipeline starts folded to its stage counts.
    const stages = panel.getByRole("list", { name: "Posts per stage" });
    await expect(stages.getByRole("listitem", { name: "Approval: 11" })).toBeVisible();
    await panel.getByRole("button", { name: "Show board" }).click();
    const approval = panel.getByRole("region", { name: "Approval column" });
    const scheduled = panel.getByRole("region", { name: "Scheduled column" });
    await expect(approval.getByRole("article")).toHaveCount(11);
    await expect(scheduled.getByRole("article")).toHaveCount(1);
    await expect(scheduled.getByRole("button", { name: "Open p2 details" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("approve-all is one logged click that approves the other eleven", async ({ browser }) => {
  const { context, page } = await openCampaign(browser);
  try {
    const bar = page.getByRole("region", { name: "Approve all" });
    await expect(bar).toContainText("approves them all");
    // The one click is the decision: no confirmation step in between.
    await bar.getByRole("button", { name: "Approve all 11" }).click();
    await expect(toast(page, "11 posts approved")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(bar).toHaveCount(0);

    for (let ref = 1; ref <= 12; ref++) {
      const card = postCard(page, `p${ref}`);
      await expect(card).toContainText("Scheduled");
      await expect(card.getByRole("button", { name: "Approve" })).toHaveCount(0);
    }

    // Exactly one audit row for the whole batch.
    const audit = await page.request.get(`${API_URL}/v1/audit`, {
      params: { action: "approval.approve_all" },
    });
    expect(audit.ok()).toBe(true);
    expect(((await audit.json()) as { items: unknown[] }).items).toHaveLength(1);
  } finally {
    await context.close();
  }
});

test("the Command Center boards the approved posts, with the budget and live status on top", async ({
  browser,
}) => {
  const { context, page } = await openCampaign(browser);
  try {
    // The Brief lists the client's one conversation, the campaign's, with its status.
    await primaryNav(page).getByRole("link", { name: "Brief", exact: true }).click();
    await briefFor(page, CLIENT);
    const listed = page.getByRole("navigation", { name: "Conversations" }).getByRole("listitem");
    await expect(listed).toHaveCount(1);
    await expect(listed.getByRole("link")).toContainText(/In production|Active/);

    await page.goto("/command");
    await expect(page.getByRole("meter", { name: "Daily token budget" })).toBeVisible();
    await expect(page.getByRole("status", { name: "Live updates: live" })).toBeVisible();
    await page.getByRole("tablist", { name: "Clients" }).getByRole("tab", { name: CLIENT }).click();
    const panel = page.getByRole("tabpanel", { name: CLIENT });
    await panel.getByRole("button", { name: "Show board" }).click();
    const scheduled = panel.getByRole("region", { name: "Scheduled column" });
    await expect(scheduled.getByRole("article")).toHaveCount(12);
    await expect(
      panel.getByRole("region", { name: "Approval column" }).getByRole("article"),
    ).toHaveCount(0);
    // With visuals the Publisher schedules every approved post as a dry run. Copy alone
    // (E2E_PIPELINE_ACTIONS=write,qa) is nothing a platform takes: each post is flagged instead.
    const alerts = panel.getByRole("region", { name: "Alerts" });
    if (PIPELINE_ACTIONS.split(",").includes("direct")) {
      await expect(alerts).toContainText("All clear");
    } else {
      await expect(alerts).toContainText("Not scheduled on");
      await expect(alerts).toContainText("The post has no visuals to publish");
    }

    // A card opens its details, with the way back to the thread.
    await scheduled.getByRole("button", { name: "Open p3 details" }).click();
    const drawer = page.getByRole("dialog", { name: /p3/ });
    await expect(drawer).toContainText(POST_FEEDBACK);
    await expect(drawer.getByRole("link", { name: "Open the campaign thread" })).toBeVisible();
  } finally {
    await context.close();
  }
});
