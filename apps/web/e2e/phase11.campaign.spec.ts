import type {
  AssetListResponse,
  CampaignActivityResponse,
  CampaignResultsResponse,
  ClientDto,
  PostListResponse,
  TaskGraphDto,
} from "@enmo/shared";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { BRIEF_COMPOSER, primaryNav, signIn, toast } from "./helpers";

/*
 * A campaign's page in four views (full experience plan, milestone 4, "campaign clarity"), against
 * the mock model, the mock image provider and no video assembler: so every picture is a stand-in
 * and no post becomes a real video, which is what the page has to say.
 *
 * A brief for five short videos, started with "Plan a campaign". The header always offers the one
 * next step: answer the Manager's question, then review the plan. The Plan view reads the plan out
 * before anything is made (five numbered deliverables, the order of work and who does it, what
 * approving starts, who renders the media). Before approval the Agents view has no work to show
 * and the Activity view lists the brief and the plan only. Approving fills the tracker: five rows,
 * each with its own steps, each marked as test stand-ins, none called a finished video. The Agents
 * view fills in with each agent's outputs; the Activity view lists what was recorded, shows an
 * event in full and opens its task's record. The conversation folds and stays folded; the
 * composer works while it is folded. On a phone all four views fit the width.
 */

test.describe.configure({ mode: "serial" });

const CLIENT = "Clarity Cafe";
const BRIEF = "Make five short videos about our cold drinks";
const ANSWER = "Instagram and TikTok, March 1–30";
/** The plan is one Manager call; CI machines aren't always quick. */
const PLAN_TIMEOUT = 60_000;
/** Strategy, then copy, shots and renders, the Adapter's cuts and the check, for five reels. */
const PIPELINE_TIMEOUT = 180_000;
const REFS = ["p1", "p2", "p3", "p4", "p5"] as const;
const PLATFORM: Readonly<Record<string, string>> = {
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
  TIKTOK: "TikTok",
};
const AGENT: Readonly<Record<string, string>> = {
  STRATEGIST: "Strategist",
  COPYWRITER: "Copywriter",
  VISUAL_DIRECTOR: "Visual Director",
  ADAPTER: "Adapter",
  MANAGER: "Manager",
};
const AGENT_STATE: Readonly<Record<string, string>> = {
  waiting: "Waiting",
  working: "Working",
  done: "Finished",
  needs_attention: "Needs attention",
  stopped: "Stopped",
};
const PHONE = { width: 390, height: 844 } as const;

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const shared: {
  state?: StorageState;
  clientId?: string;
  campaignId?: string;
  campaignPath?: string;
} = {};

async function open(browser: Browser, viewport?: { width: number; height: number }) {
  if (!shared.state || !shared.campaignPath) {
    throw new Error("The first test didn't leave a signed-in session and a campaign");
  }
  const context = await browser.newContext({
    storageState: shared.state,
    ...(viewport ? { viewport } : {}),
  });
  return { context, page: await context.newPage() };
}

async function apiGet<T>(page: Page, path: string, params?: Record<string, string>): Promise<T> {
  const response = await page.request.get(`${API_URL}/v1${path}`, { params });
  expect(response.ok(), `GET ${path} → ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}

const activityOf = (page: Page) =>
  apiGet<CampaignActivityResponse>(page, `/campaigns/${shared.campaignId!}/activity`);
const resultsOf = (page: Page) =>
  apiGet<CampaignResultsResponse>(page, `/campaigns/${shared.campaignId!}/results`);

/** The campaign's header: the one on the page with the campaign's name as its title. */
function header(page: Page): Locator {
  return page.locator("header").filter({ has: page.getByRole("heading", { level: 1 }) });
}

/** The right rail's tools on a campaign's page. */
function tools(page: Page): Locator {
  return page.getByRole("navigation", { name: "Brief tools" });
}

function conversation(page: Page): Locator {
  return page.getByRole("list", { name: "Conversation" });
}

function fold(page: Page): Locator {
  return page.getByRole("button", { name: /^Conversation \d+ messages?$/ });
}

function tracker(page: Page): Locator {
  return page.getByRole("list", { name: "Deliverables" });
}

function trackerRow(page: Page, ref: string): Locator {
  return tracker(page).getByRole("listitem", { name: `Deliverable ${ref}`, exact: true });
}

async function sideways(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** Opens a view from the rail and waits for the address and the rail to agree. */
async function openView(page: Page, name: "Chat" | "Plan" | "Agents" | "Activity") {
  await tools(page).getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(
    name === "Chat"
      ? new RegExp(`${shared.campaignPath!}$`)
      : new RegExp(`${shared.campaignPath!}\\?view=${name.toLowerCase()}$`),
  );
  await expect(tools(page).getByRole("link", { name, exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
}

test.afterAll(async ({ browser }) => {
  // Leave the roster as the later specs expect it: this client is this spec's own.
  if (!shared.state || !shared.clientId) return;
  const context = await browser.newContext({ storageState: shared.state });
  try {
    await context.request.post(`${API_URL}/v1/clients/${shared.clientId}/archive`, {
      headers: { origin: WEB_URL },
    });
  } finally {
    await context.close();
  }
});

test("the header leads from the Manager's question to the plan, and the Plan view reads it out before anything is made", async ({
  page,
}) => {
  test.setTimeout(PLAN_TIMEOUT * 2 + 60_000);
  await signIn(page, E2E_ADMIN);
  const created = await page.request.post(`${API_URL}/v1/clients`, {
    data: { name: CLIENT, brandVoice: "Bright, cold and plain. Drinks first." },
    headers: { origin: WEB_URL },
  });
  expect(created.ok(), await created.text()).toBe(true);
  shared.clientId = ((await created.json()) as ClientDto).id;

  // "Plan a campaign", then the brief: it goes to a campaign's own conversation.
  await page.goto(`/brief?client=${shared.clientId}`);
  const composer = page.getByLabel(BRIEF_COMPOSER);
  await expect(composer).toBeVisible();
  await page.getByRole("button", { name: "Plan a campaign", exact: true }).click();
  await composer.fill(BRIEF);
  await composer.press("Enter");
  await expect(page).toHaveURL(/\/brief\/[^/?]+$/);
  shared.campaignPath = new URL(page.url()).pathname;
  shared.campaignId = decodeURIComponent(shared.campaignPath.split("/").at(-1)!);
  shared.state = await page.context().storageState();
  await expect(conversation(page).getByText(BRIEF)).toBeVisible();

  // The header: where we are, the campaign's name and its client, and one next step.
  const top = header(page);
  const crumbs = top.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("link", { name: "Brief", exact: true })).toHaveAttribute(
    "href",
    `/brief?client=${shared.clientId}`,
  );
  await expect(crumbs.getByText("Campaign chat")).toHaveAttribute("aria-current", "page");
  await expect(top.getByText(CLIENT, { exact: true })).toBeVisible();
  await expect(page.getByText("← Home")).toHaveCount(0);
  // The rail: this campaign's four views, Chat the open one; the Brief stays the lit tab.
  await expect(tools(page).getByRole("link")).toHaveText([
    "Chat",
    "Brainstorm",
    "Logo ideas",
    "Plan",
    "Agents",
    "Activity",
  ]);
  await expect(tools(page).getByRole("link", { name: "Chat", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(primaryNav(page).getByRole("link", { name: "Brief", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );

  // The Manager may ask its one question first: the header's step is to answer it.
  const plan = page.getByRole("region", { name: "Plan v1" });
  const clarify = page.getByRole("region", { name: "Clarifying question" });
  await expect(clarify.or(plan).first()).toBeVisible({ timeout: PLAN_TIMEOUT });
  if (await clarify.isVisible()) {
    const answerStep = top.getByRole("button", { name: "Answer the question" });
    await expect(answerStep).toBeVisible();
    await expect(top.getByRole("status")).toHaveText("The Manager asked you one question");
    await page.getByRole("heading", { level: 1 }).click();
    await answerStep.click();
    const answer = clarify.getByLabel("Your answer");
    await expect(answer).toBeFocused();
    await answer.fill(ANSWER);
    await answer.press("Enter");
    await expect(conversation(page).getByText(ANSWER)).toBeVisible();
    await expect(answerStep).toHaveCount(0);
  }

  // The plan arrives: the header's one step is to review it.
  await expect(plan).toContainText("Awaiting approval", { timeout: PLAN_TIMEOUT });
  const reviewStep = top.getByRole("button", { name: "Review the plan" });
  await expect(reviewStep).toBeVisible();
  await expect(top.getByRole("button")).toHaveCount(1);
  await expect(top.getByRole("status")).toHaveText("Plan v1 is waiting for your approval");

  // The plan in two lines above the conversation, with the same two ways on.
  const graph = await apiGet<TaskGraphDto>(
    page,
    `/task-graphs/${(await apiGet<{ latestGraph: { id: string } }>(page, `/campaigns/${shared.campaignId}`)).latestGraph.id}`,
  );
  expect(graph.posts.map((post) => post.ref)).toEqual([...REFS]);
  expect(graph.media).toMatchObject({ videoPosts: 5, imagePosts: 0, standIn: true });
  const summary = page.getByRole("region", { name: "Plan summary" });
  await expect(summary.getByRole("heading", { name: "Plan v1" })).toBeVisible();
  await expect(summary).toContainText("Awaiting approval");
  // A video is only promised where this server joins the clips: here it doesn't.
  await expect(summary).toContainText(
    graph.media.videoOutput === "joined" ? "5 videos · " : "5 posts planned as video · ",
  );
  await summary.getByRole("button", { name: "Ask for a plan change" }).click();
  const reply = page.getByLabel("Message the Manager");
  await expect(reply).toBeFocused();
  await expect(reply).toHaveAttribute("placeholder", /change in the plan/);
  // Nothing has been made, so there is nothing to track yet.
  await expect(tracker(page)).toHaveCount(0);

  // The Plan view.
  await reviewStep.click();
  await expect(page).toHaveURL(new RegExp(`${shared.campaignPath}\\?view=plan$`));
  await expect(tools(page).getByRole("link", { name: "Plan", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(tools(page).getByRole("link", { name: "Chat", exact: true })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(primaryNav(page).getByRole("link", { name: "Brief", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  // The same header on every view; the conversation is put away, not shown twice.
  await expect(top.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(reviewStep).toBeVisible();
  await expect(conversation(page)).toBeHidden();
  const view = page.getByRole("region", { name: "Executable plan · v1" });
  await expect(view).toBeVisible();
  await expect(view).toContainText("No campaign media has been made yet");

  const delivered = view.getByRole("list", { name: "What will be delivered" });
  const rows = delivered.locator(":scope > li");
  await expect(rows).toHaveCount(5);
  for (const [index, post] of graph.posts.entries()) {
    const row = rows.nth(index);
    await expect(row).toContainText(`0${index + 1}`);
    await expect(row).toContainText(post.angle);
    await expect(row).toContainText(post.ref);
    await expect(row).toContainText("Planned");
  }

  const order = view.getByRole("list", { name: "Production order" });
  await expect(order.locator(":scope > li")).toHaveCount(5);
  for (const [name, who] of [
    ["Strategy", "Strategist"],
    ["Writing", "Copywriter"],
    ["Shots", "Visual Director"],
    ["Platform versions", "Adapter"],
    ["Check", "Manager"],
  ] as const) {
    const step = order.locator(":scope > li").filter({ hasText: who });
    await expect(step).toHaveCount(1);
    await expect(step).toContainText(name);
  }
  await expect(order.locator(":scope > li").first()).toContainText("The whole campaign");
  await expect(order.locator(":scope > li").nth(1)).toContainText("5 posts");

  const gate = view.getByRole("region", { name: "Approval and what it starts" });
  await expect(gate).toContainText("Not started until you approve this plan");
  await expect(gate).toContainText("Every post needs its own approval before it can be scheduled");
  await expect(gate.getByRole("link", { name: CLIENT })).toHaveAttribute(
    "href",
    `/clients/${shared.clientId}`,
  );

  const cost = view.getByRole("region", { name: "Cost" });
  await expect(cost).toContainText("Estimate");
  await expect(
    cost.getByRole("meter", { name: "Today's token budget with this plan" }),
  ).toBeVisible();
  const media = cost.getByRole("list", { name: "Pictures and video" });
  await expect(media).toContainText(
    graph.media.videoOutput === "joined" ? "5 videos" : "5 posts planned as video",
  );
  await expect(cost).toContainText(
    "This is a test server: pictures and video are stand-ins, not real renders.",
  );
  await expect(cost).toContainText("No price is recorded for pictures and video.");
  const decision = view.getByRole("region", { name: "Your decision" });
  await expect(decision.getByRole("button", { name: "Start making it" })).toBeVisible();
  await expect(decision.getByRole("button", { name: "Request changes" })).toBeVisible();
  // On the view the header's step leads to, the step brings the decision itself into reach.
  await page.evaluate(() => window.scrollTo(0, 0));
  await reviewStep.click();
  await expect(decision.getByRole("button", { name: "Start making it" })).toBeFocused();
  await expect(decision).toBeInViewport();

  // Before approval the agents have no work to show…
  await openView(page, "Agents");
  const agents = page.getByRole("region", { name: "Agent results" });
  await expect(agents).toContainText("The agents start working once the plan is approved.");
  await expect(agents.getByRole("list", { name: "Agents" })).toHaveCount(0);
  await expect(agents.getByRole("region", { name: "Decisions on record" })).toBeVisible();
  expect((await resultsOf(page)).started).toBe(false);

  // …and the record holds the brief and the plan only: no task, no render.
  await agents.getByRole("button", { name: "Open Activity" }).click();
  await expect(page).toHaveURL(new RegExp(`${shared.campaignPath}\\?view=activity$`));
  const activity = page.getByRole("region", { name: "Activity", exact: true });
  await expect(activity).toContainText(
    "Only what the system recorded: tasks, plans, renders and approvals.",
  );
  const { events } = await activityOf(page);
  expect(events.length).toBeGreaterThanOrEqual(2);
  for (const event of events) {
    expect(["brief_started", "brief_confirmed", "plan_proposed"]).toContain(event.kind);
  }
  const happened = activity.getByRole("region", { name: "What happened" });
  await expect(happened.locator("button[data-event]")).toHaveCount(events.length);
  for (const event of events) await expect(happened).toContainText(event.title);
  const working = activity.getByRole("region", { name: "Who is working" });
  await expect(working).toContainText("Nobody yet: the agents start once the plan is approved.");
  await expect(working).toContainText("Strategy → writing → shots → platform versions → check");
  await expect(working).toContainText("Plan waiting for approval");

  // The trail leads back to the chat, where the plan card still is.
  await top.getByRole("button", { name: "Campaign chat" }).click();
  await expect(page).toHaveURL(new RegExp(`${shared.campaignPath}$`));
  await expect(plan.getByRole("button", { name: "Start making it" })).toBeVisible();
});

test("approving the plan fills the tracker, post by post, and nothing is called a finished video", async ({
  browser,
}) => {
  test.setTimeout(PIPELINE_TIMEOUT + 90_000);
  const { context, page } = await open(browser);
  try {
    // Approved from the Plan view, with the plan card's own decision.
    await page.goto(`${shared.campaignPath!}?view=plan`);
    const view = page.getByRole("region", { name: "Executable plan · v1" });
    await view
      .getByRole("region", { name: "Your decision" })
      .getByRole("button", { name: "Start making it" })
      .click();
    await expect(toast(page, "Plan approved")).toBeVisible();
    await expect(view).toContainText(/Approved by .+ on \d{1,2} \w+ \d{4}/);
    await expect(view.getByRole("region", { name: "Your decision" })).toHaveCount(0);
    await expect(view.getByRole("region", { name: "Approval and what it starts" })).toContainText(
      /Started after approval on \d{1,2} \w+ \d{4}/,
    );

    // The chat: the plan in two lines, then five rows, one per post.
    await openView(page, "Chat");
    await expect(page.getByRole("region", { name: "Plan summary" })).toContainText(/Approved by /);
    await expect(tracker(page).locator(":scope > li")).toHaveCount(5);
    for (const ref of REFS) await expect(trackerRow(page, ref)).toBeVisible();

    await expect(page.getByText("Done: all 5 posts are ready for you.")).toBeVisible({
      timeout: PIPELINE_TIMEOUT,
    });
    const { items: posts } = await apiGet<PostListResponse>(page, "/posts", {
      campaignId: shared.campaignId!,
    });
    expect(posts).toHaveLength(5);
    for (const post of posts) {
      expect(post.placeholderVisuals).toBe(true);
      const row = trackerRow(page, post.ref);
      // What the row is, and that its pictures are stand-ins.
      await expect(row).toContainText((post.hook ?? post.angle)!.trim());
      await expect(row).toContainText("Reel");
      await expect(row).toContainText(
        post.platforms.map((platform) => PLATFORM[platform]).join(", "),
      );
      await expect(row.getByText("Test stand-ins", { exact: true })).toBeVisible();
      // Its own steps, each from what is recorded.
      const steps = row.getByRole("list", { name: `${post.ref}: steps` }).getByRole("listitem");
      const shots = post.currentAssets.length;
      expect(shots).toBeGreaterThan(0);
      const joined = post.variants.every(
        (variant) => variant.video !== null && variant.video.assembler !== "noop",
      );
      await expect(steps).toHaveText([
        /^Written/,
        new RegExp(`^Shots: ${shots} of ${shots} stand-ins drawn`),
        joined ? /^Test video made from stand-in pictures/ : /^Stand-in picture, not a video/,
        /^Checked/,
        /^Waiting for your approval/,
      ]);
      await expect(row.getByRole("link", { name: `Open in EnmoLab: ${post.ref}` })).toHaveAttribute(
        "href",
        `/lab/studio/${post.id}`,
      );
    }
    // A stand-in is never called a finished video, here or on the post cards below.
    await expect(page.getByText(/video ready/i)).toHaveCount(0);
    await expect(tracker(page).getByText("Assembled", { exact: true })).toHaveCount(0);
    const cards = page
      .getByRole("list", { name: "Posts for approval" })
      .getByRole("article", { name: /^Post p\d+$/ });
    await expect(cards).toHaveCount(5);
    for (const card of await cards.all()) {
      await expect(card.getByText("Test picture", { exact: true })).toBeVisible();
    }

    // The header's step is now the posts that wait: it brings the first of them into view.
    const top = header(page);
    const reviewPosts = top.getByRole("button", { name: "Review 5 posts" });
    await expect(reviewPosts).toBeVisible();
    await expect(top.getByRole("button")).toHaveCount(1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await reviewPosts.click();
    await expect(cards.first()).toBeInViewport();
    await expect(page.getByRole("button", { name: "Approve all 5" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("the Agents view fills in with what each agent finished", async ({ browser }) => {
  const { context, page } = await open(browser);
  try {
    await page.goto(`${shared.campaignPath!}?view=agents`);
    const view = page.getByRole("region", { name: "Agent results" });
    const results = await resultsOf(page);
    expect(results.started).toBe(true);
    expect(results.agents.map((agent) => agent.agent)).toEqual([
      "STRATEGIST",
      "COPYWRITER",
      "VISUAL_DIRECTOR",
      "ADAPTER",
      "MANAGER",
    ]);
    // Every agent's every task is done: all five have finished.
    for (const agent of results.agents) expect(agent.state, agent.agent).toBe("done");
    await expect(view).toContainText("5 of 5 agents finished");

    const cards = view.getByRole("list", { name: "Agents" }).getByRole("article");
    await expect(cards).toHaveCount(5);
    for (const agent of results.agents) {
      const name = AGENT[agent.agent]!;
      const card = view.getByRole("article", { name, exact: true });
      await expect(card).toContainText(AGENT_STATE[agent.state]!);
      await expect(card).toContainText(`${agent.done} of ${agent.total} done`);
      // One output per finished task: the strategy for the campaign, one per post for the rest.
      expect(agent.outputs.length, name).toBeGreaterThanOrEqual(
        agent.agent === "STRATEGIST" ? 1 : 5,
      );
      const outputs = card
        .getByRole("list", { name: `${name}: finished work` })
        .getByRole("listitem");
      const more = card.getByRole("button", { name: `Show all ${agent.outputs.length}` });
      if (agent.outputs.length > 5) {
        // The first five show; the rest are one press away.
        await expect(outputs).toHaveCount(5);
        await expect(more).toHaveAttribute("aria-expanded", "false");
        await more.click();
        await expect(card.getByRole("button", { name: "Show the first 5" })).toHaveAttribute(
          "aria-expanded",
          "true",
        );
      } else {
        await expect(more).toHaveCount(0);
      }
      await expect(outputs).toHaveCount(agent.outputs.length);
      // Each post's output is on its agent's card, in the output's own words.
      for (const [index, output] of agent.outputs.entries()) {
        const item = outputs.nth(index);
        await expect(item).toContainText(output.title);
        if (output.postRef) await expect(item).toContainText(output.postRef);
        if (output.detail) await expect(item).toContainText(output.detail);
      }
    }

    const decisions = view.getByRole("region", { name: "Decisions on record" });
    for (const assumption of results.decisions.assumptions) {
      await expect(decisions).toContainText(assumption);
    }
    if (
      results.decisions.assumptions.length === 0 &&
      results.decisions.sentBack.length === 0 &&
      results.decisions.learningsApplied === 0
    ) {
      await expect(decisions).toContainText("Nothing recorded yet.");
    }

    await view.getByRole("button", { name: "Open Activity" }).click();
    await expect(page).toHaveURL(new RegExp(`${shared.campaignPath!}\\?view=activity$`));
  } finally {
    await context.close();
  }
});

test("the Activity view lists what was recorded, shows an event in full and opens its task's record", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { context, page } = await open(browser);
  try {
    await page.goto(`${shared.campaignPath!}?view=activity`);
    const view = page.getByRole("region", { name: "Activity", exact: true });
    const { events, truncated } = await activityOf(page);
    expect(truncated).toBe(false);
    const kinds = new Set(events.map((event) => event.kind));
    for (const kind of ["plan_approved", "task_started", "task_finished", "render_queued"]) {
      expect(kinds, kind).toContain(kind);
    }

    // Who is working: every agent's state, the order of work, and where people decide.
    const working = view.getByRole("region", { name: "Who is working" });
    const tiles = working.getByRole("list", { name: "Agents" }).getByRole("listitem");
    await expect(tiles).toHaveCount(5);
    await expect(tiles).toContainText(Object.values(AGENT));
    for (const tile of await tiles.all()) await expect(tile).toContainText("Finished");
    await expect(working).toContainText("Strategy → writing → shots → platform versions → check");
    await expect(working).toContainText(/Plan approved by .+/);
    await expect(working).toContainText("0 of 5 posts approved");
    await expect(working).toContainText("Each post needs its own approval before it is scheduled");

    // What happened: every recorded event, the newest first.
    const happened = view.getByRole("region", { name: "What happened" });
    const rows = happened.locator("button[data-event]");
    await expect(rows).toHaveCount(events.length);
    await expect(rows.first()).toHaveAttribute("data-event", events.at(-1)!.id);
    await expect(rows.last()).toHaveAttribute("data-event", events[0]!.id);
    // No model reasoning in the record: the mock's stand-in for it never shows here.
    await expect(view).not.toContainText(/Writing p\d, a/);
    await expect(view.getByText(/thinking/i)).toHaveCount(0);
    // A render the test server drew is marked as a stand-in.
    const render = events.find((event) => event.kind === "render_queued")!;
    expect(render.standIn).toBe(true);
    await expect(
      happened.locator(`button[data-event="${render.id}"]`).getByText("Stand-in", { exact: true }),
    ).toBeVisible();

    // Nothing is selected until an event is chosen.
    const selected = view.getByRole("region", { name: "Selected" });
    await expect(selected).toContainText("Choose an event in the list");
    await expect(selected.getByRole("button", { name: "Open the full record" })).toHaveCount(0);

    // A finished task, chosen: who, about what, when and how long, and the way to its record.
    const finished = events.find(
      (event) =>
        event.kind === "task_finished" && event.agent === "COPYWRITER" && event.postRef === "p3",
    )!;
    expect(finished.taskId).not.toBeNull();
    const row = happened.locator(`button[data-event="${finished.id}"]`);
    await expect(row).toHaveAttribute("aria-pressed", "false");
    await expect(row).toContainText(finished.title);
    await expect(row).toContainText(/took (less than a second|\d+ (s|min))/);
    await row.click();
    await expect(row).toHaveAttribute("aria-pressed", "true");
    await expect(happened.locator('button[data-event][aria-pressed="true"]')).toHaveCount(1);
    await expect(selected).toContainText(finished.title);
    for (const [term, value] of [
      ["Who", "Copywriter"],
      ["About", "p3"],
    ] as const) {
      await expect(selected.locator("dl > div").filter({ hasText: term }).locator("dd")).toHaveText(
        value,
      );
    }
    await expect(selected.locator("dl > div").filter({ hasText: "When" }).locator("dd")).toHaveText(
      /^\w{3}, \d{1,2} \w+ \d{4}, \d{2}:\d{2}:\d{2}$/,
    );
    await expect(selected.locator("dl > div").filter({ hasText: "How long" })).toHaveCount(1);
    // The arrow keys move along the list.
    await page.keyboard.press("ArrowDown");
    await expect(rows.nth((await rowIndex(rows, finished.id)) + 1)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(row).toBeFocused();

    await selected.getByRole("button", { name: "Open the full record" }).click();
    const drawer = page.getByRole("dialog", { name: "Copywriter" });
    await expect(drawer).toBeVisible();
    // Opened on that task's work, not on the agent's latest.
    await expect(
      drawer
        .getByRole("navigation", { name: "This agent's work" })
        .locator('button[aria-current="true"]'),
    ).toContainText("p3");
    await expect(drawer.getByRole("heading", { name: "Writing the copy" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();

    // A person's action has no task behind it, so no record to open.
    const approved = events.find((event) => event.kind === "plan_approved")!;
    await happened.locator(`button[data-event="${approved.id}"]`).click();
    await expect(selected).toContainText(approved.title);
    await expect(
      selected.locator("dl > div").filter({ hasText: "About" }).locator("dd"),
    ).toHaveText("The whole campaign");
    await expect(selected.getByRole("button", { name: "Open the full record" })).toHaveCount(0);

    // Oldest first turns the list around.
    const order = happened.getByRole("group", { name: "Order" });
    await expect(order.getByRole("button", { name: "Newest first" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await order.getByRole("button", { name: "Oldest first" }).click();
    await expect(order.getByRole("button", { name: "Oldest first" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(rows.first()).toHaveAttribute("data-event", events[0]!.id);
    await expect(rows.last()).toHaveAttribute("data-event", events.at(-1)!.id);
    // The chosen event stays chosen.
    await expect(selected).toContainText(approved.title);
  } finally {
    await context.close();
  }
});

async function rowIndex(rows: Locator, eventId: string): Promise<number> {
  const ids = await rows.evaluateAll((nodes) =>
    nodes.map((node) => (node as HTMLElement).dataset.event ?? ""),
  );
  return ids.indexOf(eventId);
}

test("the conversation folds, stays folded across a reload, and the composer works while it is folded", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { context, page } = await open(browser);
  try {
    await page.goto(shared.campaignPath!);
    // Open by default, with everything that was in it: the plan card, the team's line, the cards.
    const toggle = fold(page);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(conversation(page)).toBeVisible();
    await expect(page.getByRole("region", { name: "Plan v1" })).toContainText("Approved");
    await expect(conversation(page).getByText(BRIEF)).toBeVisible();
    await expect(page.getByRole("list", { name: "Posts for approval" })).toBeVisible();
    await expect(page.getByText(/^The team is done/)).toBeVisible();

    // Folded: the conversation is put away; the tracker, approve-all and the composer stay.
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(conversation(page)).toBeHidden();
    await expect(page.getByRole("list", { name: "Posts for approval" })).toBeHidden();
    await expect(tracker(page).locator(":scope > li")).toHaveCount(5);
    await expect(page.getByRole("region", { name: "Approve all" })).toBeVisible();
    const composer = page.getByLabel("Message the Manager");
    await expect(composer).toBeVisible();
    await expect(composer).toBeEnabled();

    // The choice is this campaign's, and it survives a reload.
    await page.reload();
    await expect(fold(page)).toHaveAttribute("aria-expanded", "false");
    await expect(conversation(page)).toBeHidden();
    await expect(tracker(page).locator(":scope > li")).toHaveCount(5);

    // The composer works while the conversation is folded: the message is sent and counted.
    const counted = async () => Number(/\d+/.exec(await fold(page).innerText())![0]);
    const before = await counted();
    const question = "how is it going?";
    await page.getByLabel("Message the Manager").fill(question);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByLabel("Message the Manager")).toHaveValue("");
    await expect.poll(counted, { timeout: 15_000 }).toBeGreaterThan(before);
    await expect(fold(page)).toHaveAttribute("aria-expanded", "false");
    await expect(conversation(page)).toBeHidden();

    // Unfolded: the message is there, and so is the Manager's answer.
    await fold(page).click();
    await expect(fold(page)).toHaveAttribute("aria-expanded", "true");
    await expect(conversation(page).getByText(question)).toBeVisible();
    await expect(page.getByText(/of \d+ posts are waiting for approval/)).toBeVisible({
      timeout: 30_000,
    });
    await page.reload();
    await expect(fold(page)).toHaveAttribute("aria-expanded", "true");
    await expect(conversation(page)).toBeVisible();

    // "Review 5 posts" opens a folded conversation, since that is where the cards are.
    await fold(page).click();
    await expect(conversation(page)).toBeHidden();
    await header(page).getByRole("button", { name: "Review 5 posts" }).click();
    await expect(fold(page)).toHaveAttribute("aria-expanded", "true");
    await expect(
      page
        .getByRole("list", { name: "Posts for approval" })
        .getByRole("article", { name: /^Post p\d+$/ })
        .first(),
    ).toBeInViewport();
  } finally {
    await context.close();
  }
});

test("EnmoLab marks the campaign's stand-ins: no deliverable reads as finished, no picture as a video", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { context, page } = await open(browser);
  try {
    // A tracker row opens its post in EnmoLab's Studio.
    await page.goto(shared.campaignPath!);
    await trackerRow(page, "p1").getByRole("link", { name: "Open in EnmoLab: p1" }).click();
    await expect(page).toHaveURL(/\/lab\/studio\/[^/?]+$/);
    await expect(page.getByText("Test stand-ins, ready to review", { exact: true })).toBeVisible({
      timeout: 15_000,
    });

    // Deliverables: five cards, each a stand-in waiting for review, none "Ready for your review".
    await page.goto(`/lab?client=${shared.clientId!}`);
    const cards = page.getByRole("list", { name: "Deliverables" }).getByRole("article");
    await expect(cards).toHaveCount(5);
    for (const card of await cards.all()) {
      await expect(
        card.getByText("Test stand-ins, ready to review", { exact: true }),
      ).toBeVisible();
      await expect(card.getByText("Test stand-ins", { exact: true })).toBeVisible();
    }
    await expect(page.getByText("Ready for your review", { exact: true })).toHaveCount(0);
    await page.getByRole("group", { name: "Kind" }).getByRole("button", { name: "Videos" }).click();
    await expect(cards).toHaveCount(5);

    // Shots: every take is a picture the test server drew, said to be that, never badged as video.
    await page.getByRole("tab", { name: /^Shots/ }).click();
    const takes = page.getByRole("list", { name: "Takes" }).getByRole("article");
    await expect(takes.first()).toBeVisible();
    const marked = async () => {
      expect(await takes.count()).toBeGreaterThan(0);
      for (const take of (await takes.all()).slice(0, 6)) {
        await expect(take.getByText("Stand-in ready", { exact: true })).toBeVisible();
        await expect(take.getByText("Ready", { exact: true })).toHaveCount(0);
        // The chip fits its tile: none of it is cut off at the picture's edge.
        expect(
          await take.getByText("Stand-in ready", { exact: true }).evaluate((chip) => {
            // The row of chips is inset from the picture's edges: the chip stays inside it.
            const row = chip.closest("div")!.getBoundingClientRect();
            const box = chip.getBoundingClientRect();
            return box.left >= row.left - 0.5 && box.right <= row.right + 0.5;
          }),
        ).toBe(true);
        // The play badge names itself "Video" for assistive tech: no stand-in wears it.
        await expect(take.getByText("Video", { exact: true })).toHaveCount(0);
      }
    };
    await marked();
    // The Videos shelf is named for what was planned: it says these are not videos.
    const videoShots = await apiGet<AssetListResponse>(page, "/assets", {
      clientId: shared.clientId!,
      kind: "VIDEO",
    });
    expect(videoShots.items.length).toBeGreaterThan(0);
    for (const take of videoShots.items) {
      expect(take.provider).toBe("mock");
      expect(take.mimeType?.startsWith("video/") ?? false).toBe(false);
    }
    await page
      .getByRole("tablist", { name: "Shelves" })
      .getByRole("tab", { name: "Videos" })
      .click();
    await expect(page.getByRole("note")).toContainText(
      "The test server drew a picture in place of each video shot here: none of these is a video.",
    );
    await marked();
  } finally {
    await context.close();
  }
});

test("on a phone all four views fit the width, and the rail's tools are in reach", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { context, page } = await open(browser, PHONE);
  try {
    await page.goto(shared.campaignPath!);
    await expect(header(page).getByRole("heading", { level: 1 })).toBeVisible();
    await expect(tracker(page).locator(":scope > li")).toHaveCount(5);
    await expect(header(page).getByRole("button", { name: "Review 5 posts" })).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);

    for (const [name, region] of [
      ["Plan", "Executable plan · v1"],
      ["Agents", "Agent results"],
      ["Activity", "Activity"],
    ] as const) {
      const tool = tools(page).getByRole("link", { name, exact: true });
      await expect(tool).toBeInViewport({ ratio: 1 });
      await openView(page, name);
      const view = page.getByRole("region", { name: region, exact: true });
      await expect(view).toBeVisible();
      await expect(header(page).getByRole("heading", { level: 1 })).toBeVisible();
      // Every card of the view has drawn before the page is measured.
      if (name === "Plan") {
        await expect(
          view.getByRole("list", { name: "What will be delivered" }).locator(":scope > li"),
        ).toHaveCount(5);
      } else if (name === "Agents") {
        await expect(view.getByRole("list", { name: "Agents" }).getByRole("article")).toHaveCount(
          5,
        );
      } else {
        await expect(view.locator("button[data-event]").first()).toBeVisible();
      }
      expect(await sideways(page), `${name} view`).toBeLessThanOrEqual(0);
    }

    // On a phone the chosen event's details sit under the list, and come into view when chosen.
    const view = page.getByRole("region", { name: "Activity", exact: true });
    const selected = view.getByRole("region", { name: "Selected" });
    await view.locator("button[data-event]").first().click();
    await expect(selected).toBeInViewport();
    expect(await sideways(page)).toBeLessThanOrEqual(0);

    await openView(page, "Chat");
    await expect(tracker(page).locator(":scope > li")).toHaveCount(5);
    await expect(page.getByLabel("Message the Manager")).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  } finally {
    await context.close();
  }
});

test("approving the posts shows in the tracker, the plan and the record", async ({ browser }) => {
  test.setTimeout(90_000);
  const { context, page } = await open(browser);
  try {
    await page.goto(shared.campaignPath!);
    const approval = (ref: string) =>
      trackerRow(page, ref)
        .getByRole("list", { name: `${ref}: steps` })
        .getByRole("listitem")
        .last();
    // One by one, on their cards (phase2.spec.ts expects its approve-all to be the only one the
    // workspace has logged): each row changes on its own, and the header counts down.
    for (const [index, ref] of REFS.entries()) {
      await expect(approval(ref)).toHaveText(/^Waiting for your approval/);
      await page
        .getByRole("article", { name: `Post ${ref}`, exact: true })
        .getByRole("button", { name: "Approve", exact: true })
        .click();
      await expect(toast(page, `${ref} approved`)).toBeVisible();
      // Approved on a test server is still a stand-in, and says so.
      await expect(approval(ref)).toHaveText(/^Approved \(test stand-ins\)/);
      const left = REFS.length - index - 1;
      if (left > 0) {
        await expect(
          header(page).getByRole("button", {
            name: `Review ${left} ${left === 1 ? "post" : "posts"}`,
          }),
        ).toBeVisible();
      }
    }
    // Nothing waits on the viewer any more: the header has no button.
    await expect(header(page).getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Approve all" })).toHaveCount(0);

    await openView(page, "Plan");
    const delivered = page
      .getByRole("region", { name: "Executable plan · v1" })
      .getByRole("list", { name: "What will be delivered" });
    await expect(delivered.locator(":scope > li")).toHaveCount(5);
    await expect(delivered.getByText("Planned", { exact: true })).toHaveCount(0);
    await expect(delivered.getByText(/\(test stand-ins\)$/)).toHaveCount(5);

    await openView(page, "Activity");
    const view = page.getByRole("region", { name: "Activity", exact: true });
    await expect(view.getByRole("region", { name: "Who is working" })).toContainText(
      "5 of 5 posts approved",
    );
    const { events } = await activityOf(page);
    expect(events.filter((event) => event.kind === "approved")).toHaveLength(5);
    await expect(view.locator("button[data-event]")).toHaveCount(events.length);
  } finally {
    await context.close();
  }
});
