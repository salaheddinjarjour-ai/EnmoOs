import type { AssetListResponse, ClientDto, ConversationListResponse } from "@enmo/shared";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { BRIEF_COMPOSER, briefFor, primaryNav, signIn } from "./helpers";

/*
 * A client's conversations (full experience plan, milestone 3), against the mock model and the
 * mock image provider: the Brief is "New conversation" for the client chosen in the client bar; a
 * picture asked for in plain words is made straight away, shown as the test picture it is, kept in
 * EnmoLab and changed version by version; words that could mean an image or a campaign get one
 * question and make nothing until it is answered; a campaign goes to its own conversation, the
 * one with the plan; a question is answered with where the answer comes from; and the rail lists
 * them all, on a phone too.
 */

test.describe.configure({ mode: "serial" });

const CLIENT = "Conversation Cafe";
const OTHER = "Conversation Bakery";
const VOICE = "Calm, warm and plain. Coffee without the fuss.";
const PICTURE = "Make a picture of a latte on a marble table";
const CHANGE = "make it warmer";
const UNCLEAR = "Ramadan offer";
const QUESTION = "What is their tone of voice?";
const ONE_QUESTION = "Do you want one image now, or a campaign I plan with you first?";
/** A render by the mock provider takes a few seconds; CI isn't always quick. */
const RENDER_TIMEOUT = 45_000;

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const shared: {
  state?: StorageState;
  clientId?: string;
  otherId?: string;
  picturePath?: string;
  campaignPath?: string;
  questionPath?: string;
} = {};

async function open(browser: Browser, viewport?: { width: number; height: number }) {
  if (!shared.state || !shared.clientId) {
    throw new Error("The first test didn't leave a signed-in session and a client");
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

async function createClient(page: Page, data: Record<string, unknown>): Promise<string> {
  const created = await page.request.post(`${API_URL}/v1/clients`, {
    data,
    headers: { origin: WEB_URL },
  });
  expect(created.ok(), await created.text()).toBe(true);
  return ((await created.json()) as ClientDto).id;
}

/** Every version of every picture made in the client's conversations. */
async function picturesMade(page: Page): Promise<number> {
  const { items } = await apiGet<AssetListResponse>(page, "/assets", {
    clientId: shared.clientId!,
    role: "STANDALONE",
    allVersions: "true",
  });
  return items.length;
}

function rail(page: Page) {
  return page.getByRole("navigation", { name: "Conversations" });
}

function conversation(page: Page) {
  return page.getByRole("list", { name: "Conversation" });
}

async function sideways(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

async function expectLoaded(image: Locator): Promise<void> {
  await expect(image).toBeVisible();
  await expect(image).toHaveJSProperty("complete", true);
  expect(await image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
}

test.afterAll(async ({ browser }) => {
  // Leave the roster as the later specs expect it: these two clients are this spec's own.
  if (!shared.state) return;
  const context = await browser.newContext({ storageState: shared.state });
  try {
    for (const id of [shared.clientId, shared.otherId]) {
      if (!id) continue;
      await context.request.post(`${API_URL}/v1/clients/${id}/archive`, {
        headers: { origin: WEB_URL },
      });
    }
  } finally {
    await context.close();
  }
});

test("the Brief starts a conversation for the client chosen in the client bar", async ({
  page,
}) => {
  await signIn(page, E2E_ADMIN);
  shared.clientId = await createClient(page, { name: CLIENT, brandVoice: VOICE });
  shared.otherId = await createClient(page, { name: OTHER });
  shared.state = await page.context().storageState();

  // With several clients and none chosen there is nothing to send to: the Brief asks who it is for.
  await page.goto("/home");
  await primaryNav(page).getByRole("link", { name: "Brief", exact: true }).click();
  await expect(page).toHaveURL(/\/brief$/);
  await expect(page.getByRole("heading", { level: 1, name: "New conversation" })).toBeVisible();
  const choose = page.getByRole("region", { name: "Choose a client" });
  await expect(choose.getByRole("link", { name: CLIENT, exact: true })).toHaveAttribute(
    "href",
    `/brief?client=${shared.clientId}`,
  );
  await expect(choose.getByRole("link", { name: OTHER, exact: true })).toBeVisible();
  await expect(choose.getByRole("link", { name: "Create a new client project" })).toHaveAttribute(
    "href",
    "/clients/new",
  );
  await expect(page.getByLabel(BRIEF_COMPOSER)).toHaveCount(0);
  // The Brief has no client picker or "new client" dialog of its own any more.
  await expect(page.getByLabel("Who is it for?")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /New client/ })).toHaveCount(0);

  // Chosen in the client bar: the three starters, the composer, and the client's conversations.
  const composer = await briefFor(page, CLIENT);
  await expect(page).toHaveURL(new RegExp(`/brief\\?client=${shared.clientId}$`));
  await expect(choose).toHaveCount(0);
  const starters = page.getByRole("group", { name: "Ways to start" });
  for (const [name, note] of [
    ["Make an image", "Starts right away"],
    ["Plan a campaign", "A plan comes first, and you approve every post"],
    ["Ask about this client", "Answers say where they come from"],
  ] as const) {
    const starter = starters.getByRole("button", { name, exact: true });
    await expect(starter).toHaveAttribute("aria-pressed", "false");
    await expect(starter).toHaveAccessibleDescription(note);
  }
  // A starter is chosen with a press and let go of with another.
  const image = starters.getByRole("button", { name: "Make an image", exact: true });
  await image.click();
  await expect(image).toHaveAttribute("aria-pressed", "true");
  await expect(starters.getByText("makes one image right away")).toBeVisible();
  await image.click();
  await expect(image).toHaveAttribute("aria-pressed", "false");
  await expect(starters.getByText("Or just type")).toBeVisible();
  await expect(composer).toBeEnabled();

  await expect(rail(page).getByText("Conversations", { exact: true })).toBeVisible();
  await expect(rail(page).getByText("No conversations yet.")).toBeVisible();
  await expect(rail(page).getByRole("link", { name: "New conversation" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("a ready request is filled in line by line, and a rough one is made clear", async ({
  browser,
}) => {
  const { context, page } = await open(browser);
  try {
    await page.goto(`/brief?client=${shared.clientId}`);
    const composer = page.getByLabel(BRIEF_COMPOSER);
    const ready = page.getByRole("group", { name: "Not sure how to put it?" });
    const starters = page.getByRole("group", { name: "Ways to start" });

    // A reel: its lines to fill in, the campaign starter chosen, and nothing to send yet.
    await ready.getByRole("button", { name: "Reel", exact: true }).click();
    await expect(composer).toHaveValue(
      "A reel about: \nThe goal: \nWhat must appear: \nHow it ends: \nWhere and when it is posted: ",
    );
    await expect(
      starters.getByRole("button", { name: "Plan a campaign", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
    await expect(page.getByLabel("Language of the posts")).toBeVisible();

    // Enter goes to the next line instead of sending; what is filled in stays when the kind changes.
    await page.keyboard.type("the iced line");
    await page.keyboard.press("Enter");
    await page.keyboard.type("more orders");
    await ready.getByRole("button", { name: "Post", exact: true }).click();
    await expect(composer).toHaveValue(
      "A post about: the iced line\nThe goal: more orders\nWhat must appear: \nWhere and when it is posted: ",
    );

    // Made clear: only the lines that say something, a question to answer, and a way back.
    await page.getByRole("button", { name: "Improve the request" }).click();
    await expect(composer).toHaveValue(
      "Request: A post about: the iced line\nThe goal: more orders",
    );
    await page.getByRole("button", { name: "When should it go out?" }).click();
    await page.keyboard.type("Thursday");
    await expect(composer).toHaveValue(/\nWhen should it go out\? Thursday$/);
    await page.getByRole("button", { name: "Back to my words" }).click();
    await expect(composer).toHaveValue(/^A post about: the iced line\n/);

    // How to write one, from the box itself.
    await page.getByRole("button", { name: "How to write a clear request" }).click();
    const help = page.getByRole("dialog", { name: "How to write a clear request" });
    await expect(help.getByText("The same request, vague and clear")).toBeVisible();
    await help.getByRole("tab", { name: "The steps" }).click();
    await expect(page.getByRole("dialog", { name: "How ENMO OS works" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("a picture asked for in plain words is made at once, labelled as a test picture, and kept in EnmoLab", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { context, page } = await open(browser);
  try {
    await page.goto(`/brief?client=${shared.clientId}`);
    const composer = page.getByLabel(BRIEF_COMPOSER);
    await composer.fill(PICTURE);
    await composer.press("Enter");

    // No starter was chosen: the words say it is a picture, so a quick conversation opens.
    await expect(page).toHaveURL(/\/brief\/c\/[^/]+$/);
    shared.picturePath = new URL(page.url()).pathname;
    await expect(page.getByRole("heading", { level: 1, name: PICTURE })).toBeVisible();
    await expect(page.getByText("Quick conversation", { exact: true })).toBeVisible();
    await expect(conversation(page).getByText(PICTURE, { exact: true })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Making it now." })).toBeVisible();
    // A picture is on its way, not an answer: nothing claims to be thinking.
    await expect(page.getByText("Thinking…")).toHaveCount(0);

    // The finished picture, said to be what it is: a stand-in drawn by the test server.
    const picture = conversation(page).getByRole("img", { name: "Picture, version 1" });
    await expect(picture).toBeVisible({ timeout: RENDER_TIMEOUT });
    await expectLoaded(picture);
    await expect(conversation(page).getByText("Here it is.")).toBeVisible();
    await expect(conversation(page).getByText("Version 1", { exact: true })).toBeVisible();
    await expect(
      conversation(page).getByText(`What I understood: A picture: ${PICTURE}`),
    ).toBeVisible();
    await expect(
      conversation(page).getByText(
        "This is a test picture drawn by the test server, not a real render.",
      ),
    ).toBeVisible();
    await expect(page.getByText("Making it now.")).toHaveCount(0);
    await expect(conversation(page).getByRole("link", { name: "Download" })).toHaveAttribute(
      "download",
      "picture-v1",
    );
    // The page is titled after the conversation, and the client bar names its client.
    await expect(page).toHaveTitle(new RegExp(`^${PICTURE}`));
    await expect
      .poll(() =>
        page
          .getByLabel("Client", { exact: true })
          .evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.textContent ?? ""),
      )
      .toBe(CLIENT);

    // EnmoLab keeps it, under the client, away from the posts' shots.
    await conversation(page).getByRole("link", { name: "Open in EnmoLab" }).click();
    await expect(page).toHaveURL(new RegExp(`/lab\\?client=${shared.clientId}#picture-`));
    const kept = page.getByRole("region", { name: "From your conversations" });
    await expect(kept).toBeVisible();
    await expect(kept).toBeInViewport();
    await expectLoaded(kept.getByRole("img", { name: "Picture, version 1" }));
    await expect(kept.getByText("Test picture", { exact: true })).toBeVisible();
    await expect(kept.getByText("Version 1")).toBeVisible();
    await expect(kept.getByRole("link", { name: "Download" })).toBeVisible();
    await expect(kept.getByRole("link", { name: "Open conversation" })).toHaveAttribute(
      "href",
      shared.picturePath,
    );

    // It opens in the drawer like a take, but there is no shot to regenerate and no review.
    await kept.getByRole("button", { name: "Open picture, version 1" }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("heading", { name: /Picture/ })).toBeVisible();
    await expect(drawer.getByText("Asked for in a conversation")).toBeVisible();
    await expect(drawer.getByText("Ask for a revision")).toHaveCount(0);
    await expect(drawer.getByText(/Visual Director/)).toHaveCount(0);
    await expect(
      drawer.getByRole("link", { name: "Ask for a change in its conversation" }),
    ).toHaveAttribute("href", shared.picturePath);
    await drawer.getByRole("button", { name: "Close" }).click();
    await expect(drawer).toBeHidden();

    // Another client's EnmoLab doesn't show it, and with none there is no such section.
    await page.goto(`/lab?client=${shared.otherId}`);
    await expect(page.getByRole("tablist", { name: "Lab sections" })).toBeVisible();
    await expect(page.getByRole("region", { name: "From your conversations" })).toHaveCount(0);

    await page.goto(`/lab?client=${shared.clientId}`);
    await page
      .getByRole("region", { name: "From your conversations" })
      .getByRole("link", { name: "Open conversation" })
      .click();
    await expect(page).toHaveURL(new RegExp(`${shared.picturePath}$`));
  } finally {
    await context.close();
  }
});

test("a change asked of a picture becomes its next version", async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await open(browser);
  try {
    await page.goto(shared.picturePath!);
    await expect(conversation(page).getByRole("img", { name: "Picture, version 1" })).toBeVisible();

    // "Request a change" makes the next message a change to exactly this picture.
    const change = conversation(page).getByRole("button", { name: "Request a change" });
    await expect(change).toHaveCount(1);
    await change.click();
    await expect(change).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Changing version 1", { exact: true })).toBeVisible();
    const composer = page.getByLabel("Message the Manager");
    await expect(composer).toBeFocused();
    // The chip lets go of the picture, and the button takes it again.
    await page.getByRole("button", { name: "Stop changing version 1" }).click();
    await expect(page.getByText("Changing version 1", { exact: true })).toHaveCount(0);
    await change.click();
    await expect(page.getByText("Changing version 1", { exact: true })).toBeVisible();

    await composer.fill(CHANGE);
    await composer.press("Enter");
    await expect(conversation(page).getByText(CHANGE, { exact: true })).toBeVisible();
    await expect(page.getByText("Changing version 1", { exact: true })).toHaveCount(0);

    const second = conversation(page).getByRole("img", { name: "Picture, version 2" });
    await expect(second).toBeVisible({ timeout: RENDER_TIMEOUT });
    await expectLoaded(second);
    await expect(conversation(page).getByText("Here is version 2.")).toBeVisible();
    // Both versions stay in the conversation; only the newest can be changed again.
    await expect(conversation(page).getByRole("img", { name: "Picture, version 1" })).toBeVisible();
    await expect(change).toHaveCount(1);
    await expect(
      conversation(page)
        .getByRole("listitem")
        .filter({ has: page.getByRole("img", { name: "Picture, version 2" }) })
        .getByRole("button", { name: "Request a change" }),
    ).toBeVisible();
    expect(await picturesMade(page)).toBe(2);

    // EnmoLab shows the newest version of the picture, once.
    await page.goto(`/lab?client=${shared.clientId}`);
    const kept = page.getByRole("region", { name: "From your conversations" });
    await expect(kept.getByRole("img", { name: "Picture, version 2" })).toBeVisible();
    await expect(kept.getByRole("img")).toHaveCount(1);
    await expect(kept.getByText(CHANGE)).toBeVisible();
  } finally {
    await context.close();
  }
});

test("words that could mean either get one question, and a campaign goes to its own conversation", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { context, page } = await open(browser);
  try {
    await page.goto(shared.picturePath!);
    await rail(page).getByRole("link", { name: "New conversation" }).click();
    await expect(page).toHaveURL(new RegExp(`/brief\\?client=${shared.clientId}$`));

    const composer = page.getByLabel(BRIEF_COMPOSER);
    await composer.fill(UNCLEAR);
    await composer.press("Enter");

    // One question, in the page under the composer, and nothing made.
    const question = page.getByRole("group", { name: ONE_QUESTION });
    await expect(question).toBeVisible();
    await expect(question.getByText(`You wrote: “${UNCLEAR}”`)).toBeVisible();
    await expect(question.getByText("Nothing has been made yet.")).toBeVisible();
    for (const name of ["One image now", "Plan a campaign", "Just answer me"]) {
      await expect(question.getByRole("button", { name, exact: true })).toBeVisible();
    }
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(composer).toHaveValue(UNCLEAR);
    await expect(page).toHaveURL(new RegExp(`/brief\\?client=${shared.clientId}$`));
    const { items: before } = await apiGet<ConversationListResponse>(page, "/conversations", {
      clientId: shared.clientId!,
    });
    expect(before).toHaveLength(1);
    expect(await picturesMade(page)).toBe(2);

    // "Plan a campaign" opens the campaign's own conversation, the one with the plan.
    await question.getByRole("button", { name: "Plan a campaign", exact: true }).click();
    await expect(page).toHaveURL(/\/brief\/[^/]+$/);
    shared.campaignPath = new URL(page.url()).pathname;
    expect(shared.campaignPath.startsWith("/brief/c/")).toBe(false);
    await expect(conversation(page).getByText(UNCLEAR)).toBeVisible();
    await expect(page.getByLabel("Message the Manager")).toBeVisible();

    // No picture was made, and the campaign is the client's second conversation.
    expect(await picturesMade(page)).toBe(2);
    const { items: after } = await apiGet<ConversationListResponse>(page, "/conversations", {
      clientId: shared.clientId!,
    });
    expect(after.map((item) => item.kind).sort()).toEqual(["CAMPAIGN", "QUICK"]);
    expect(after.find((item) => item.kind === "CAMPAIGN")?.campaign?.id).toBe(
      decodeURIComponent(shared.campaignPath.split("/").at(-1)!),
    );
  } finally {
    await context.close();
  }
});

test("a question about the client is answered with where the answer comes from", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { context, page } = await open(browser);
  try {
    await page.goto(`/brief?client=${shared.clientId}`);
    const composer = page.getByLabel(BRIEF_COMPOSER);
    await composer.fill(QUESTION);
    await composer.press("Enter");

    await expect(page).toHaveURL(/\/brief\/c\/[^/]+$/);
    shared.questionPath = new URL(page.url()).pathname;
    expect(shared.questionPath).not.toBe(shared.picturePath);
    await expect(conversation(page).getByText(QUESTION)).toBeVisible();

    // The answer quotes the profile and says which part of it.
    await expect(conversation(page).getByText(VOICE, { exact: false })).toBeVisible({
      timeout: 30_000,
    });
    await expect(conversation(page).getByText("From: Brand voice", { exact: true })).toBeVisible();
    // Answered: nothing is waited for any more, and nothing was made.
    await expect(page.getByText("Thinking…")).toHaveCount(0);
    await expect(conversation(page).getByRole("img", { name: /^Picture/ })).toHaveCount(0);
    expect(await picturesMade(page)).toBe(2);
  } finally {
    await context.close();
  }
});

test("the rail lists the client's conversations and moves between them", async ({ browser }) => {
  const { context, page } = await open(browser);
  try {
    await page.goto(shared.questionPath!);
    const list = rail(page);
    const links = {
      picture: list.locator(`a[href="${shared.picturePath}"]`),
      campaign: list.locator(`a[href="${shared.campaignPath}"]`),
      question: list.locator(`a[href="${shared.questionPath}"]`),
    };
    // The one written in last comes first; each says what it is.
    await expect(list.getByRole("listitem")).toHaveCount(3);
    await expect(list.getByRole("listitem").first()).toContainText(QUESTION);
    await expect(links.question).toHaveAttribute("aria-current", "page");
    await expect(links.question).toContainText("Quick");
    await expect(links.picture).toContainText(PICTURE);
    await expect(links.picture).toContainText("Quick");
    await expect(links.picture).not.toHaveAttribute("aria-current", "page");
    await expect(links.campaign).toContainText("Briefing");

    await links.picture.click();
    await expect(page).toHaveURL(new RegExp(`${shared.picturePath}$`));
    await expect(page.getByRole("heading", { level: 1, name: PICTURE })).toBeVisible();
    await expect(links.picture).toHaveAttribute("aria-current", "page");
    await expect(links.question).not.toHaveAttribute("aria-current", "page");
    await expect(conversation(page).getByRole("img", { name: "Picture, version 2" })).toBeVisible();
    // The Brief stays the lit place in the top bar, as it does on a campaign's page.
    await expect(
      primaryNav(page).getByRole("link", { name: "Brief", exact: true }),
    ).toHaveAttribute("aria-current", "page");

    // A campaign opens on the campaign's own screen, and the rail is still its client's.
    await links.campaign.click();
    await expect(page).toHaveURL(new RegExp(`${shared.campaignPath}$`));
    await expect(conversation(page).getByText(UNCLEAR)).toBeVisible();
    await expect(links.campaign).toHaveAttribute("aria-current", "page");
    await expect(list.getByRole("listitem")).toHaveCount(3);

    // The other client's list is its own.
    await list.getByRole("link", { name: "New conversation" }).click();
    await expect(page).toHaveURL(new RegExp(`/brief\\?client=${shared.clientId}$`));
    await page.getByLabel("Client", { exact: true }).selectOption({ label: OTHER });
    await expect(page).toHaveURL(new RegExp(`/brief\\?client=${shared.otherId}$`));
    await expect(list.getByText("No conversations yet.")).toBeVisible();
    await expect(list.getByRole("listitem")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("a logo asked for in words still lands on Logo ideas", async ({ browser }) => {
  const { context, page } = await open(browser);
  try {
    await page.goto(`/brief?client=${shared.clientId}`);
    // The hint under the composer leads there as well.
    await expect(page.getByRole("link", { name: "logo ideas", exact: true })).toHaveAttribute(
      "href",
      "/logo",
    );
    await page.getByLabel(BRIEF_COMPOSER).fill("I need a logo for my bakery");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page).toHaveURL(/\/logo\?text=/);
    await expect(page.getByRole("heading", { name: "Logo ideas", exact: true })).toBeVisible();
    await expect(page.getByLabel(/What does the business do/)).toHaveValue(
      "I need a logo for my bakery",
    );
  } finally {
    await context.close();
  }
});

test("on a phone the conversations fold into a disclosure and the composer stays usable", async ({
  browser,
}) => {
  const { context, page } = await open(browser, { width: 390, height: 844 });
  try {
    // A quick conversation: the list is folded above it, with its count.
    await page.goto(shared.picturePath!);
    await expect(conversation(page).getByRole("img", { name: "Picture, version 2" })).toBeVisible();
    const fold = page.getByRole("button", { name: "Conversations (3)", exact: true });
    await expect(fold).toHaveAttribute("aria-expanded", "false");
    const question = rail(page).locator(`a[href="${shared.questionPath}"]`);
    await expect(question).toBeHidden();
    expect(await sideways(page), "the conversation scrolls sideways").toBeLessThanOrEqual(0);

    const composer = page.getByLabel("Message the Manager");
    await expect(composer).toBeInViewport();
    await composer.fill("a little darker");
    await expect(composer).toHaveValue("a little darker");
    const send = page.getByRole("button", { name: "Send", exact: true });
    await expect(send).toBeEnabled();
    await expect(send).toBeInViewport({ ratio: 1 });
    await composer.fill("");

    // Unfolded, it lists the conversations inside the window; opening one folds it again.
    await fold.click();
    await expect(fold).toHaveAttribute("aria-expanded", "true");
    await expect(question).toBeVisible();
    expect(await sideways(page), "the unfolded list scrolls sideways").toBeLessThanOrEqual(0);
    const box = await question.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    await question.click();
    await expect(page).toHaveURL(new RegExp(`${shared.questionPath}$`));
    await expect(fold).toHaveAttribute("aria-expanded", "false");
    await expect(conversation(page).getByText("From: Brand voice", { exact: true })).toBeVisible();
    expect(await sideways(page), "the answer scrolls sideways").toBeLessThanOrEqual(0);

    // "New conversation": the starters stack, and the composer and its button fit the window.
    await page.goto(`/brief?client=${shared.clientId}`);
    const starters = page.getByRole("group", { name: "Ways to start" });
    await expect(starters.getByRole("button", { name: "Ask about this client" })).toBeVisible();
    const first = page.getByLabel(BRIEF_COMPOSER);
    await expect(first).toBeVisible();
    await first.fill(UNCLEAR);
    await first.press("Enter");
    const one = page.getByRole("group", { name: ONE_QUESTION });
    await expect(one).toBeVisible();
    for (const name of ["One image now", "Plan a campaign", "Just answer me"]) {
      await expect(one.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
    }
    expect(await sideways(page), "New conversation scrolls sideways").toBeLessThanOrEqual(0);

    // EnmoLab's section for the pictures fits too.
    await page.goto(`/lab?client=${shared.clientId}#from-conversations`);
    const kept = page.getByRole("region", { name: "From your conversations" });
    await expect(kept.getByRole("img", { name: "Picture, version 2" })).toBeVisible();
    expect(await sideways(page), "EnmoLab scrolls sideways").toBeLessThanOrEqual(0);
  } finally {
    await context.close();
  }
});
