import type {
  ApprovalListResponse,
  ApproveScheduleResponse,
  CampaignDto,
  CampaignListResponse,
  ClientDto,
  ConversationListResponse,
  CreateInviteResponse,
  PostListResponse,
  ResultsResponse,
  ScheduleProposalDto,
  SchedulePlanResponse,
  SessionResponse,
} from "@enmo/shared";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  changeGoneNote,
  planHref,
  proposalWhen,
  READ_ONLY_NOTE,
  TOO_SOON_NOTE,
} from "../src/components/calendar/plan-model";
import { formatCount, formatRate } from "../src/components/results/results-model";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { BRIEF_COMPOSER, signIn, toast } from "./helpers";

/*
 * The publishing plan (full experience plan, milestone 7), against the mock model, mock pictures
 * and dry-run publishing. A three-post campaign for a client in Riyadh is brought to approval and
 * approved; with "Approve each publishing time first" on (every new client's default), the
 * Publisher's three times wait in the plan: low confidence on a fresh client, version 1, and dashed
 * as Suggested on the calendar, whose dialog leads to the plan and has no Approve of its own. An
 * editor sees the plan but can't approve or change a time. On a phone the checks come first, and a
 * row's change form opens with the focus in it and closes back onto its button; when that time is
 * changed from outside while its form is open, the form goes, the page says why, and nothing stays
 * locked. Every calendar chip draws what its legend sample draws: a Scheduled test run (a clock)
 * and a Not posted one (a crossed-out circle) look different, each like its sample, and each
 * says its state in its hover text. A change saved from the calendar's dialog still answers once
 * the dialog has closed: a refusal (the time was moved meanwhile) as an error toast in the
 * server's words, a success (the person closed it) as the usual toast.
 *
 * Changing a time makes version 2; a time under half an hour away is refused in the server's
 * words, and so is a version that went stale while the page held it. A time that comes too close
 * can't be approved and is left out of "Approve all", which approves the other two, each saying so.
 * The approved time is Scheduled on the calendar at its client-local time. Once the posts go out
 * (test runs) and are measured, Results says which numbers are test numbers, on every figure that
 * counts them, and at phone width every post's figures and source fit the screen. What we
 * learned has nothing yet (three posts are too few for the Analyst), and the Brief takes a
 * suggestion as its composer's text once, sending nothing (still nothing seconds later). With the
 * setting off, the plan says times go out at once.
 */

test.describe.configure({ mode: "serial" });

const CLIENT = "Plan Cafe";
const TIMEZONE = "Asia/Riyadh";
const POSTS = 3;
const PLAN_TIMEOUT = 60_000;
const PIPELINE_TIMEOUT = 180_000;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const PHONE = { width: 390, height: 844 } as const;
const EDITOR = {
  email: "plan.editor@enmo.test",
  name: "Rana Editor",
  password: "plan-editor-pass-123",
};

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const shared: {
  state?: StorageState;
  clientId?: string;
  campaignId?: string;
  windowStart?: string;
  windowEnd?: string;
  adminName?: string;
  scheduled?: ScheduleProposalDto;
  /** How the Scheduled chip looked on the calendar, to set the Not posted one against. */
  scheduledLook?: Look;
} = {};

interface Look {
  border: string;
  background: string;
  mark: string | null;
}

/** What a chip (or a legend sample) draws: its border, its ground and its mark. */
function look(element: Locator): Promise<Look> {
  return element.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      border: `${style.borderTopStyle} ${style.borderTopColor}`,
      background: style.backgroundColor,
      mark: node.querySelector("[data-mark]")?.getAttribute("data-mark") ?? null,
    };
  });
}

/**
 * What a person sees of a chip's state: its hover text starts with the state's word, and its mark
 * is a shape (at least 9px across), not a hairline.
 */
async function seenAs(chip: Locator, title: RegExp): Promise<void> {
  await expect(chip).toHaveAttribute("title", title);
  const box = await chip.locator("[data-mark]").boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(9);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(9);
}

/** Holds the page's next "change time" request until `release()`; `held` settles once it is held. */
async function holdNextChange(page: Page): Promise<{ held: Promise<void>; release: () => void }> {
  let release: () => void = () => {};
  let markHeld: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    markHeld = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    /\/v1\/schedule-proposals\/[^/]+\/change$/,
    async (route) => {
      markHeld();
      await gate;
      await route.continue();
    },
    { times: 1 },
  );
  return { held, release: () => release() };
}

/** A chip carries its state, and looks exactly like the legend's sample of that state. */
async function looksLikeItsSample(page: Page, chip: Locator, state: string): Promise<Look> {
  await expect(chip).toHaveAttribute("data-state", state);
  const sample = page
    .getByRole("list", { name: "What the calendar shows" })
    .locator(`[data-state="${state}"]`);
  await expect
    .poll(async () => {
      const [own, drawn] = await Promise.all([look(chip), look(sample)]);
      return { own, drawn, same: JSON.stringify(own) === JSON.stringify(drawn) };
    })
    .toMatchObject({ same: true, own: { mark: state } });
  return look(chip);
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

async function open(browser: Browser, viewport?: { width: number; height: number }) {
  if (!shared.state || !shared.clientId || !shared.campaignId) {
    throw new Error("The first test didn't leave a signed-in session and approved posts");
  }
  const context = await browser.newContext({
    storageState: shared.state,
    ...(viewport ? { viewport } : {}),
  });
  return { context, page: await context.newPage() };
}

async function apiGet<T>(page: Page, route: string, params?: Record<string, string>): Promise<T> {
  const response = await page.request.get(`${API_URL}/v1${route}`, { params });
  expect(response.ok(), `GET ${route} → ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}

async function apiPost<T>(page: Page, route: string, data: unknown = {}): Promise<T> {
  const response = await page.request.post(`${API_URL}/v1${route}`, {
    data,
    headers: { origin: WEB_URL },
  });
  expect(response.ok(), `POST ${route} → ${response.status()} ${await response.text()}`).toBe(true);
  return (await response.json()) as T;
}

async function clockNow(page: Page): Promise<number> {
  const { now } = await apiGet<{ now: string }>(page, "/e2e/clock");
  return Date.parse(now);
}

async function advanceClockTo(page: Page, target: number): Promise<void> {
  const now = await clockNow(page);
  if (target > now) await apiPost(page, "/e2e/clock", { advanceMs: Math.ceil(target - now) });
}

/** The day and HH:MM an instant reads as in a time zone. */
function localParts(ms: number, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ms);
  const part = (type: string) => parts.find((entry) => entry.type === type)!.value;
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    time: `${part("hour")}:${part("minute")}`,
  };
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function planOf(page: Page) {
  return apiGet<SchedulePlanResponse>(page, "/schedule-proposals", {
    clientId: shared.clientId!,
  });
}

function waitingList(page: Page): Locator {
  return page.getByRole("list", { name: "Waiting for approval" });
}

function approvedList(page: Page): Locator {
  return page.getByRole("list", { name: "Approved" });
}

/** The plan's rows themselves (each row has a list of its platforms inside). */
function rowsOf(list: Locator): Locator {
  return list.locator(":scope > li");
}

function row(list: Locator, proposal: ScheduleProposalDto): Locator {
  return list.getByRole("listitem", {
    name: `${proposal.ref} on Instagram, ${proposalWhen(proposal)}`,
    exact: true,
  });
}

async function sideways(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** Opens a page, passing the first sign-in prompt of a new account if it comes. */
async function gotoPast(page: Page, path: string, ready: Locator): Promise<void> {
  await page.goto(path);
  const notNow = page.getByRole("button", { name: "Not now" });
  await expect(ready.or(notNow)).toBeVisible();
  if (await notNow.isVisible()) {
    await notNow.click();
    await page.goto(path);
  }
  await expect(ready).toBeVisible();
}

test("approved posts' times wait in the publishing plan, low confidence on a fresh client", async ({
  page,
}) => {
  test.setTimeout(PLAN_TIMEOUT + PIPELINE_TIMEOUT + 90_000);
  await signIn(page, E2E_ADMIN);
  const client = await apiPost<ClientDto>(page, "/clients", {
    name: CLIENT,
    timezone: TIMEZONE,
    brandVoice: "Calm, green and plain. Iced drinks first.",
    enabledPlatforms: ["INSTAGRAM"],
  });
  // Every new client has a person approve each publishing time first.
  expect(client.scheduleApproval).toBe(true);
  shared.clientId = client.id;
  shared.state = await page.context().storageState();
  shared.adminName = (await apiGet<SessionResponse>(page, "/auth/me")).user.name;

  // A brief that says everything, over a week from the day after tomorrow: no question asked.
  const now = await clockNow(page);
  shared.windowStart = isoDay(now + 2 * DAY_MS);
  shared.windowEnd = isoDay(now + 8 * DAY_MS);
  const campaign = await apiPost<CampaignDto>(page, "/campaigns", {
    clientId: client.id,
    message: `Spring campaign for ${CLIENT}: ${POSTS} statics on Instagram, ${shared.windowStart} to ${shared.windowEnd}, push the iced line`,
  });
  shared.campaignId = campaign.id;
  let graphId = "";
  await expect
    .poll(
      async () => {
        const latest = (await apiGet<CampaignDto>(page, `/campaigns/${campaign.id}`)).latestGraph;
        graphId = latest?.status === "PROPOSED" ? latest.id : "";
        return graphId;
      },
      { timeout: PLAN_TIMEOUT, intervals: [1_000] },
    )
    .not.toBe("");
  await apiPost(page, `/task-graphs/${graphId}/approve`);
  await expect
    .poll(
      async () =>
        (await apiGet<PostListResponse>(page, "/posts", { campaignId: campaign.id })).items.map(
          (post) => post.status,
        ),
      { timeout: PIPELINE_TIMEOUT, intervals: [2_000] },
    )
    .toEqual(Array.from({ length: POSTS }, () => "PENDING_APPROVAL"));

  // Every post's content is approved: the Publisher's times wait for a person.
  const rounds = await apiGet<ApprovalListResponse>(page, "/approvals", {
    campaignId: campaign.id,
  });
  expect(rounds.items).toHaveLength(POSTS);
  for (const round of rounds.items) {
    await apiPost(page, `/approvals/${round.id}/decision`, { decision: "APPROVE" });
  }
  await expect
    .poll(async () => (await planOf(page)).waiting.length, { timeout: 90_000 })
    .toBe(POSTS);
  const { waiting } = await planOf(page);
  for (const suggestion of waiting) {
    expect(suggestion).toMatchObject({
      version: 1,
      status: "PROPOSED",
      confidence: "LOW",
      tooSoon: false,
    });
  }
  const posts = (await apiGet<PostListResponse>(page, "/posts", { campaignId: campaign.id })).items;
  // Nothing is scheduled yet; each post says a time is suggested.
  for (const post of posts) {
    expect(post.publishing.map((entry) => entry.status)).toEqual([null]);
  }

  // The plan: when, from where, how sure (honestly low), and which version.
  await page.goto(planHref(client.id));
  await expect(page.getByRole("heading", { level: 1, name: "Publishing plan" })).toBeVisible();
  await expect(
    page.getByText("A manager approves each time before anything is scheduled."),
  ).toBeVisible();
  const first = waiting[0]!;
  const item = row(waitingList(page), first);
  await expect(item).toContainText(proposalWhen(first));
  await expect(item).toContainText("Low confidence");
  await expect(item).toContainText(first.confidenceNote!);
  await expect(item).toContainText("Version 1");
  await expect(item).toContainText(first.reason);
  await expect(rowsOf(waitingList(page))).toHaveCount(POSTS);
  await expect(page.getByRole("button", { name: `Approve all ${POSTS}` })).toBeVisible();
  const checks = page.getByRole("complementary", { name: "Publishing checks" });
  await expect(checks).toContainText(`Waiting for a time${POSTS}`);
  await expect(checks).toContainText(
    "Nothing is connected for Instagram: posts there go out as a test, never really published.",
  );
  await expect(checks).toContainText(`Times are in ${TIMEZONE}, the client's time zone.`);
  await expect(checks).toContainText("doesn't skip the checks at publishing time");
  await expect(page.getByRole("region", { name: "Approved" })).toContainText(
    "scheduled at once by the client's setting",
  );

  // The calendar: dashed as Suggested, never draggable, every look in the legend, and the plan
  // (not an Approve) is where the dialog leads.
  await page.goto(`/calendar?client=${client.id}&month=${first.localDate.slice(0, 7)}`);
  await expect(
    page.getByRole("link", { name: `Publishing plan, ${POSTS} times waiting for approval` }),
  ).toBeVisible();
  const legend = page.getByRole("list", { name: "What the calendar shows" });
  for (const word of ["Planned", "Suggested", "Scheduled", "Live", "Not posted (test)", "Failed"]) {
    await expect(legend.getByText(word, { exact: true })).toBeVisible();
  }
  await expect(legend).toContainText("A test run: nothing is posted on the account");
  const chip = page.getByRole("button", {
    name: `${CLIENT} · Instagram · ${first.localTime} · suggested, waiting for approval · ${first.title}`,
  });
  await expect(chip).toBeVisible();
  await expect(chip).not.toHaveAttribute("aria-roledescription", "draggable");
  await chip.click();
  const dialog = page.getByRole("dialog", { name: `${CLIENT} · Instagram` });
  await expect(dialog).toContainText("until a manager approves this time in the publishing plan");
  await expect(dialog.getByRole("button", { name: /Approve/ })).toHaveCount(0);
  const toPlan = dialog.getByRole("link", { name: "Open the publishing plan" });
  await expect(toPlan).toHaveAttribute("href", planHref(client.id, campaign.id));
  await expect(toPlan).toHaveClass(/bg-enmo/);
  await expect(dialog.getByRole("button", { name: "Change time" })).toBeVisible();
  await page.keyboard.press("Escape");

  // With every client in the month there is no one plan to count.
  await page.goto(`/calendar?month=${first.localDate.slice(0, 7)}`);
  // The header's button and the rail's tool, neither with a count.
  await expect(page.getByRole("link", { name: "Publishing plan", exact: true })).toHaveCount(2);
});

test("an editor sees the plan but can't approve or change a time", async ({ browser }) => {
  const admin = await open(browser);
  let token = "";
  try {
    const invite = await apiPost<CreateInviteResponse>(admin.page, "/invites", {
      email: EDITOR.email,
      role: "EDITOR",
    });
    token = invite.token;
  } finally {
    await admin.context.close();
  }
  const context = await browser.newContext();
  try {
    const accepted = await context.request.post(`${API_URL}/v1/invites/${token}/accept`, {
      data: { name: EDITOR.name, password: EDITOR.password },
      headers: { origin: WEB_URL },
    });
    expect(accepted.ok(), await accepted.text()).toBe(true);
    const page = await context.newPage();
    await gotoPast(
      page,
      planHref(shared.clientId!),
      page.getByRole("list", { name: "Waiting for approval" }),
    );
    await expect(page.getByText(READ_ONLY_NOTE)).toBeVisible();
    await expect(rowsOf(waitingList(page))).toHaveCount(POSTS);
    await expect(page.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Change time" })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("on a phone the checks come first, and a row's change form opens and closes in place", async ({
  browser,
}) => {
  const { context, page } = await open(browser, PHONE);
  try {
    await page.goto(planHref(shared.clientId!));
    const checks = page.getByRole("complementary", { name: "Publishing checks" });
    await expect(checks).toBeVisible();
    const list = waitingList(page);
    await expect(list).toBeVisible();
    expect((await checks.boundingBox())!.y).toBeLessThan((await list.boundingBox())!.y);

    const first = rowsOf(list).first();
    await first.scrollIntoViewIfNeeded();
    const approve = first.getByRole("button", { name: /^Approve / });
    const change = first.getByRole("button", { name: "Change time" });
    await expect(approve).toBeInViewport();
    await expect(change).toBeInViewport();
    expect(await sideways(page)).toBe(0);

    await change.click();
    const form = first.getByRole("form", { name: "Change the time" });
    await expect(form).toBeVisible();
    await expect(form.getByLabel("Day")).toBeFocused();
    // Nothing is approved while a time is being changed.
    await expect(page.getByRole("button", { name: /^Approve / }).first()).toBeDisabled();
    expect(await sideways(page)).toBe(0);
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(form).toHaveCount(0);
    await expect(first.getByRole("button", { name: "Change time" })).toBeFocused();

    // Another manager moves the time whose form is open (version 2, an hour later, so it stays
    // last). The row leaves the list with its form; the page says why and takes the focus the form
    // had, and every Approve and Change time works again without a reload.
    const last = (await planOf(page)).waiting.at(-1)!;
    const lastRow = row(list, last);
    await lastRow.scrollIntoViewIfNeeded();
    await lastRow.getByRole("button", { name: "Change time" }).click();
    await expect(
      lastRow.getByRole("form", { name: "Change the time" }).getByLabel("Day"),
    ).toBeFocused();
    await expect(page.getByRole("button", { name: `Approve all ${POSTS}` })).toBeDisabled();
    const later = localParts(Date.parse(last.slotStart) + HOUR_MS, TIMEZONE);
    const moved = await apiPost<ScheduleProposalDto>(
      page,
      `/schedule-proposals/${last.id}/change`,
      { date: later.date, time: later.time },
    );
    expect(moved.version).toBe(2);
    await expect(row(list, last)).toHaveCount(0);
    await expect(page.getByRole("form", { name: "Change the time" })).toHaveCount(0);
    await expect(row(list, moved)).toContainText("Version 2");
    const why = page.getByRole("status").filter({ hasText: "The time you were changing" });
    await expect(why).toHaveText(changeGoneNote(`${last.ref} on Instagram, ${proposalWhen(last)}`));
    await expect(why).toBeFocused();
    await expect(page.getByRole("button", { name: `Approve all ${POSTS}` })).toBeEnabled();
    const approves = page.getByRole("button", { name: /^Approve / });
    const changes = page.getByRole("button", { name: "Change time" });
    await expect(changes).toHaveCount(POSTS);
    for (const button of [...(await approves.all()), ...(await changes.all())]) {
      await expect(button).toBeEnabled();
    }
    expect(await sideways(page)).toBe(0);
  } finally {
    await context.close();
  }
});

test("a changed time is a new version; refusals keep the server's words; a time too soon waits; Approve all approves the rest", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { context, page } = await open(browser);
  try {
    const clientId = shared.clientId!;
    // No live updates on this page: it keeps what it read, so a version can go stale under it.
    await page.route(/\/v1\/events/, (route) => route.abort());
    const { waiting } = await planOf(page);
    const [first, second, third] = waiting as [
      ScheduleProposalDto,
      ScheduleProposalDto,
      ScheduleProposalDto,
    ];
    await page.goto(planHref(clientId));
    const item = row(waitingList(page), first);
    await item.getByRole("button", { name: "Change time" }).click();
    const form = item.getByRole("form", { name: "Change the time" });

    // Ten minutes from now, in the client's zone: under the half hour a slot needs.
    const soon = localParts((await clockNow(page)) + 10 * 60_000, TIMEZONE);
    await form.getByLabel("Day").fill(soon.date);
    await form.getByLabel(`Time (${TIMEZONE})`).fill(soon.time);
    const refused = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        /\/schedule-proposals\/[^/]+\/change$/.test(new URL(response.url()).pathname),
    );
    await form.getByRole("button", { name: "Save as a new version" }).click();
    const answer = await refused;
    expect(answer.status()).toBe(409);
    const words = ((await answer.json()) as { error: { message: string } }).error.message;
    await expect(form.getByRole("alert")).toHaveText(words);

    // A day of the window nobody else uses, at midday, with a note: version 2, a person's choice.
    const taken = new Set(waiting.map((proposal) => proposal.localDate));
    let day = shared.windowStart!;
    while (taken.has(day) && day < shared.windowEnd!) {
      day = isoDay(Date.parse(`${day}T00:00:00Z`) + DAY_MS);
    }
    expect(taken.has(day)).toBe(false);
    await form.getByLabel("Day").fill(day);
    await form.getByLabel(`Time (${TIMEZONE})`).fill("12:15");
    await form.getByLabel("Why (optional)").fill("Before the lunch rush");
    await form.getByRole("button", { name: "Save as a new version" }).click();
    await expect(toast(page, /version 2$/)).toBeVisible();
    const v2 = (await planOf(page)).waiting.find((proposal) => proposal.postId === first.postId)!;
    expect(v2).toMatchObject({
      version: 2,
      localDate: day,
      localTime: "12:15",
      source: "manual",
      confidence: null,
      createdBy: { name: shared.adminName! },
    });
    const v2Row = row(waitingList(page), v2);
    await expect(v2Row).toContainText("Version 2");
    await expect(v2Row).toContainText(`Chosen by ${shared.adminName!}`);
    await expect(v2Row).toContainText("A person chose it");
    // The focus is back on the row's own "Change time".
    await expect(v2Row.getByRole("button", { name: "Change time" })).toBeFocused();

    // Someone else moves it again (version 3) while this page still shows version 2.
    const v3 = await apiPost<ScheduleProposalDto>(page, `/schedule-proposals/${v2.id}/change`, {
      date: day,
      time: "13:45",
    });
    expect(v3.version).toBe(3);
    const decided = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith("/schedule-proposals/approve"),
    );
    await v2Row.getByRole("button", { name: /^Approve / }).click();
    const verdict = (await (await decided).json()) as ApproveScheduleResponse;
    expect(verdict.results).toHaveLength(1);
    expect(verdict.results[0]!.outcome).toBe("refused");
    const staleWords = verdict.results[0]!.message!;
    await expect(page.getByRole("alert").filter({ hasText: staleWords })).toBeVisible();
    // Version 2 left the list; version 3 is there instead.
    await expect(row(waitingList(page), v2)).toHaveCount(0);
    await expect(row(waitingList(page), v3)).toContainText("Version 3");

    // The third time is moved to 45 minutes from now, then the clock moves on 20 minutes: it is
    // inside the half-hour lead, so it can only be changed, and "Approve all" leaves it out.
    const later = localParts((await clockNow(page)) + 45 * 60_000, TIMEZONE);
    const close = await apiPost<ScheduleProposalDto>(
      page,
      `/schedule-proposals/${third.id}/change`,
      { date: later.date, time: later.time },
    );
    await advanceClockTo(page, (await clockNow(page)) + 20 * 60_000);
    await expect
      .poll(async () =>
        (await planOf(page)).waiting.map((proposal) => [proposal.id, proposal.tooSoon]),
      )
      .toContainEqual([close.id, true]);
    await page.reload();
    const closeRow = row(waitingList(page), {
      ...close,
      ...(await planOf(page)).waiting.find((proposal) => proposal.id === close.id)!,
    });
    await expect(closeRow).toContainText(TOO_SOON_NOTE);
    await expect(closeRow.getByRole("button", { name: /^Approve / })).toBeDisabled();

    // Approve all: the other two, each saying how it went.
    await page.getByRole("button", { name: "Approve all 2" }).click();
    await expect(toast(page, "2 times approved")).toBeVisible();
    await expect(rowsOf(waitingList(page))).toHaveCount(1);
    await expect(row(waitingList(page), v3)).toHaveCount(0);
    const approved = approvedList(page);
    for (const proposal of [v3, second]) {
      const done = row(approved, proposal);
      await expect(done).toContainText(`Approved by ${shared.adminName!}`);
      await expect(done).toContainText("Approved: scheduled for");
    }

    const plan = await planOf(page);
    expect(plan.waiting.map((proposal) => proposal.id)).toEqual([close.id]);
    expect(plan.approved).toHaveLength(2);
    shared.scheduled = plan.approved.find((proposal) => proposal.postId === first.postId)!;
    expect(shared.scheduled).toMatchObject({
      status: "APPROVED",
      localTime: "13:45",
      decidedBySetting: false,
    });
    const post = (
      await apiGet<PostListResponse>(page, "/posts", { campaignId: shared.campaignId! })
    ).items.find((candidate) => candidate.id === first.postId)!;
    expect(post.publishing.map((entry) => [entry.status, entry.scheduledFor])).toEqual([
      ["SCHEDULED", v3.slotStart],
    ]);

    // The calendar: Scheduled at 13:45 Riyadh time, and who approved it says so.
    await page.goto(`/calendar?client=${clientId}&month=${day.slice(0, 7)}`);
    const chip = page.getByRole("button", {
      name: `${CLIENT} · Instagram · 13:45 · Scheduled · ${v3.title}`,
    });
    await expect(chip).toBeVisible();
    // A Scheduled chip draws the legend's Scheduled sample (solid, with a clock), and says so on
    // hover.
    shared.scheduledLook = await looksLikeItsSample(page, chip, "scheduled");
    await seenAs(chip, /^Scheduled · 13:45 Instagram · /);
    await chip.click();
    await expect(page.getByRole("dialog", { name: `${CLIENT} · Instagram` })).toContainText(
      `Approved by ${shared.adminName!}.`,
    );
  } finally {
    await context.close();
  }
});

test("a change made in the calendar's dialog still answers once the dialog has closed", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { context, page } = await open(browser);
  try {
    const clientId = shared.clientId!;
    const [left] = (await planOf(page)).waiting;
    expect(left).toBeDefined();
    // A day past the campaign's window, which no other post uses.
    const day = isoDay((await clockNow(page)) + 10 * DAY_MS);
    const dialog = page.getByRole("dialog", { name: `${CLIENT} · Instagram` });
    const form = dialog.getByRole("form", { name: "Change the time" });

    // The save is held on its way while someone else moves the same time: it leaves the calendar
    // and the dialog closes with it. The refusal then arrives as a toast, in the server's words.
    await page.goto(`/calendar?client=${clientId}&month=${left!.localDate.slice(0, 7)}`);
    await page
      .getByRole("button", {
        name: `${CLIENT} · Instagram · ${left!.localTime} · suggested, waiting for approval · ${left!.title}`,
      })
      .click();
    await dialog.getByRole("button", { name: "Change time" }).click();
    await form.getByLabel("Day").fill(day);
    await form.getByLabel(`Time (${TIMEZONE})`).fill("10:00");
    const refusal = await holdNextChange(page);
    const refused = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        /\/schedule-proposals\/[^/]+\/change$/.test(new URL(response.url()).pathname),
    );
    await form.getByRole("button", { name: "Save as a new version" }).click();
    await refusal.held;
    const moved = await apiPost<ScheduleProposalDto>(
      page,
      `/schedule-proposals/${left!.id}/change`,
      { date: day, time: "16:00" },
    );
    await expect(dialog).toBeHidden();
    refusal.release();
    const answer = await refused;
    expect(answer.status()).toBe(409);
    const words = ((await answer.json()) as { error: { message: string } }).error.message;
    await expect(toast(page, `${CLIENT} · Instagram: the time wasn't changed`)).toBeVisible();
    await expect(toast(page, words)).toBeVisible();

    // The person closes the dialog while the save is on its way: its answer still says so.
    await page.goto(`/calendar?client=${clientId}&month=${day.slice(0, 7)}`);
    await page
      .getByRole("button", {
        name: `${CLIENT} · Instagram · 16:00 · suggested, waiting for approval · ${moved.title}`,
      })
      .click();
    await dialog.getByRole("button", { name: "Change time" }).click();
    await form.getByLabel(`Time (${TIMEZONE})`).fill("11:00");
    const success = await holdNextChange(page);
    await form.getByRole("button", { name: "Save as a new version" }).click();
    await success.held;
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    success.release();
    await expect(toast(page, `${CLIENT} · Instagram: version ${moved.version + 1}`)).toBeVisible();
    expect(
      (await planOf(page)).waiting.find((proposal) => proposal.postId === left!.postId),
    ).toMatchObject({ version: moved.version + 1, localDate: day, localTime: "11:00" });
  } finally {
    await context.close();
  }
});

test("Results say where the numbers come from, and no figure that counts test numbers reads as real", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const { context, page } = await open(browser);
  try {
    const clientId = shared.clientId!;
    const campaignId = shared.campaignId!;
    // They go out at their slots (test runs: no account), then are measured.
    const plan = await planOf(page);
    const last = Math.max(...plan.approved.map((proposal) => Date.parse(proposal.slotStart)));
    await advanceClockTo(page, last + 60_000);
    await apiPost(page, "/e2e/ticks/publish");
    await expect
      .poll(
        async () =>
          (await apiGet<PostListResponse>(page, "/posts", { campaignId })).items
            .flatMap((post) => post.publishing)
            .filter((entry) => entry.status === "PUBLISHED" && entry.dryRun).length,
        { timeout: 45_000 },
      )
      .toBe(2);

    // The calendar: the time came for a test run, and its chip looks like the legend's "Not posted
    // (test)", not like the Scheduled chip it was, in the month and in the phone agenda alike.
    const scheduled = shared.scheduled!;
    const notPostedName = `${CLIENT} · Instagram · ${scheduled.localTime} · Not posted (test) · ${scheduled.title}`;
    const desktop = page.viewportSize()!;
    await page.goto(`/calendar?client=${clientId}&month=${scheduled.localDate.slice(0, 7)}`);
    const inMonth = page.getByRole("button", { name: notPostedName });
    const notPosted = await looksLikeItsSample(page, inMonth, "not-posted");
    await seenAs(
      inMonth,
      new RegExp(`^Not posted \\(test\\) · ${scheduled.localTime} Instagram · `),
    );
    expect(notPosted).not.toEqual(shared.scheduledLook);
    expect(notPosted.background).not.toBe(shared.scheduledLook!.background);
    await page.setViewportSize(PHONE);
    const inAgenda = page.getByRole("button", { name: notPostedName });
    await expect(inAgenda).toBeVisible();
    await looksLikeItsSample(page, inAgenda, "not-posted");
    await page.setViewportSize(desktop);

    await advanceClockTo(page, last + 73 * HOUR_MS);
    await apiPost(page, "/e2e/ticks/metrics");
    await expect
      .poll(
        async () =>
          (await apiGet<ResultsResponse>(page, "/results", { clientId, campaignId })).testPosts,
        { timeout: 45_000 },
      )
      .toBe(2);

    await page.goto(`/results?client=${clientId}&campaign=${campaignId}`);
    await expect(page.getByLabel("Campaign")).toHaveValue(campaignId);
    await expect(page.getByRole("note").filter({ hasText: "test numbers" })).toHaveText(
      "2 platform posts here have test numbers: they were never really published. The totals include them.",
    );
    await expect(page.getByText(/· Last measured \d/)).toBeVisible();
    // Every tile counts test numbers in, and says so; the post count doesn't say "published".
    const totals = page.getByRole("region", { name: "Totals" });
    await expect(totals.getByText("Posts out", { exact: true })).toBeVisible();
    await expect(totals.getByText("Posts published", { exact: true })).toHaveCount(0);
    await expect(totals.getByText("Includes test runs, never really published")).toBeVisible();
    await expect(totals.getByText(/Includes test numbers/)).toHaveCount(5);
    for (const name of ["By platform", "By post type"]) {
      await expect(page.getByRole("region", { name })).toContainText("Includes test numbers");
    }
    const table = page.getByRole("region", { name: "Every post" });
    await expect(table.locator("thead")).toContainText("Numbers from");
    const firstRow = table.locator("tbody tr").first();
    await expect(firstRow).toContainText("Test numbers");
    await expect(firstRow).toContainText(/days? after posting · measured \d/);
    // A test run's time is said as a test run's, never as published.
    await expect(firstRow).toContainText(/Test run \d/);
    await expect(firstRow).not.toContainText("Published");
    // Each figure is read with its column and its row's name, in the layout on screen.
    const figureHeaders = () =>
      page
        .getByRole("region", { name: "By platform" })
        .locator("td[headers]")
        .first()
        .evaluate((cell) =>
          cell
            .getAttribute("headers")!
            .split(" ")
            .map((id) => document.getElementById(id))
            .filter(
              (header): header is HTMLElement =>
                header !== null && header.getClientRects().length > 0,
            )
            .map((header) => header.textContent.trim()),
        );
    expect(await figureHeaders()).toEqual(["Posts", expect.stringMatching(/^Instagram/)]);

    // At phone width nothing needs a sideways scroll: the breakdowns fit their cards, and every
    // post's figures and source sit under its name, wrapped to the screen.
    const [shown] = (await apiGet<ResultsResponse>(page, "/results", { clientId, campaignId }))
      .posts;
    await page.setViewportSize(PHONE);
    // The layout settles a moment after the resize.
    await expect.poll(() => sideways(page)).toBe(0);
    expect(await figureHeaders()).toEqual(["Posts", expect.stringMatching(/^Instagram/)]);
    for (const name of ["By platform", "By post type", "Every post"]) {
      const scroller = page.getByRole("region", { name }).locator(".overflow-x-auto");
      expect(
        await scroller.evaluate((element) => element.scrollWidth - element.clientWidth),
        `${name} scrolls sideways`,
      ).toBeLessThanOrEqual(0);
    }
    await firstRow.scrollIntoViewIfNeeded();
    const source = firstRow.getByText(/days? after posting · measured \d/).locator("visible=true");
    await expect(source).toBeVisible();
    expect(
      await source.evaluate((element) => {
        const card = element.closest("section")!.getBoundingClientRect();
        const cell = element.closest("td")!;
        return {
          own: element.scrollWidth <= element.clientWidth,
          cell: cell.scrollWidth <= cell.clientWidth,
          inside: element.getBoundingClientRect().right <= card.right + 0.5,
        };
      }),
    ).toEqual({ own: true, cell: true, inside: true });
    const figures = firstRow.getByLabel("Figures");
    for (const value of [formatCount(shown!.views), formatRate(shown!.engagementRate)]) {
      await expect(figures.getByText(value, { exact: true })).toBeInViewport();
    }
    const onPhone = await firstRow.innerText();
    expect(onPhone).toMatch(/Test run \d/);
    expect(onPhone).not.toContain("Published");
    await page.setViewportSize(desktop);
    await expect(
      page
        .getByRole("navigation", { name: "Results tools" })
        .getByRole("link", { name: "What we learned" }),
    ).toHaveAttribute("href", `/results/insights?client=${clientId}`);

    // The campaign's page leads to its results and its publishing plan.
    await page.goto(`/brief/${campaignId}`);
    const header = page.locator("header").filter({ has: page.getByRole("heading", { level: 1 }) });
    await expect(header.getByRole("link", { name: "Results", exact: true })).toHaveAttribute(
      "href",
      `/results?client=${clientId}&campaign=${campaignId}`,
    );
    await expect(
      header.getByRole("link", { name: "Publishing plan", exact: true }),
    ).toHaveAttribute("href", planHref(clientId, campaignId));
  } finally {
    await context.close();
  }
});

test("What we learned says when there is nothing yet, and the Brief takes a suggestion once, sending nothing", async ({
  browser,
}) => {
  const { context, page } = await open(browser);
  try {
    const clientId = shared.clientId!;
    // Three measured posts are too few for the Analyst (it needs a week of scored posts), so the
    // page has no learning to show here: the learning cards are covered by unit tests.
    await page.goto(`/results/insights?client=${clientId}`);
    await expect(page.getByRole("heading", { level: 1, name: "What we learned" })).toBeVisible();
    await expect(page.getByText(`Nothing learned for ${CLIENT} yet.`)).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Results tools" })
        .getByRole("link", { name: "What we learned" }),
    ).toHaveAttribute("aria-current", "page");

    // "Use in a new Brief": the suggestion is the composer's text, read once, never sent by itself.
    const campaignsBefore = (await apiGet<CampaignListResponse>(page, "/campaigns", { clientId }))
      .items.length;
    const conversationsBefore = (
      await apiGet<ConversationListResponse>(page, "/conversations", { clientId })
    ).items.length;
    const suggestion = "Open on the drink in the first second, then the price.";
    await page.goto(`/brief?client=${clientId}&text=${encodeURIComponent(suggestion)}`);
    const composer = page.getByLabel(BRIEF_COMPOSER);
    await expect(composer).toHaveValue(suggestion);
    await expect(page).toHaveURL(new RegExp(`/brief\\?client=${clientId}$`));
    // Nothing goes out by itself, now or a few seconds later, while the text sits in the composer.
    const counts = async () => [
      (await apiGet<CampaignListResponse>(page, "/campaigns", { clientId })).items.length,
      (await apiGet<ConversationListResponse>(page, "/conversations", { clientId })).items.length,
    ];
    const waitedUntil = Date.now() + 3_000;
    while (Date.now() < waitedUntil) {
      expect(await counts()).toEqual([campaignsBefore, conversationsBefore]);
      await page.waitForTimeout(500);
    }
    await expect(composer).toHaveValue(suggestion);
    expect(await counts()).toEqual([campaignsBefore, conversationsBefore]);
    // Read once: a reload doesn't bring it back.
    await page.reload();
    await expect(page.getByLabel(BRIEF_COMPOSER)).toHaveValue("");
    expect(await counts()).toEqual([campaignsBefore, conversationsBefore]);
  } finally {
    await context.close();
  }
});

test("with the client's setting off, the plan says times go out at once", async ({ browser }) => {
  const { context, page } = await open(browser);
  try {
    const clientId = shared.clientId!;
    await page.goto(`/clients/${clientId}?tab=client-access`);
    const setting = page.getByRole("checkbox", { name: /Approve each publishing time first/ });
    await expect(setting).toBeChecked();
    // The box shows what is saved: it turns off once the API has the change.
    await setting.click();
    await expect(toast(page, `${CLIENT}'s publishing times are scheduled at once`)).toBeVisible();
    await expect(setting).not.toBeChecked();
    await page.goto(planHref(clientId));
    await expect(page.getByRole("note").filter({ hasText: "scheduled at once" })).toContainText(
      `${CLIENT}'s publishing times are scheduled at once: nobody approves them first.`,
    );
    await expect(
      page.getByText("For this client its times are scheduled at once", { exact: false }),
    ).toBeVisible();
    await expect(page.getByText("A manager approves each time before")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open the setting" })).toHaveAttribute(
      "href",
      `/clients/${clientId}?tab=client-access`,
    );
    await page.request.patch(`${API_URL}/v1/clients/${clientId}`, {
      data: { scheduleApproval: true },
      headers: { origin: WEB_URL },
    });
  } finally {
    await context.close();
  }
});
