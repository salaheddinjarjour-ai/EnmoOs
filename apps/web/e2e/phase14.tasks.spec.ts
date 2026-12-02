import { expect, test, type Browser, type Page } from "@playwright/test";
import type { SessionResponse, TeamTaskCardDto } from "@enmo/shared";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { primaryNav, signIn } from "./helpers";

/*
 * The team's Tasks board (the partner's board, live at /tasks) inside the full experience: it is a
 * main tab of its own, the tab counts the viewer's open tasks, a task added on the board lands in
 * its column, ticking it done moves it to Done and clears the count, and at phone width the page
 * never scrolls sideways. Improved here: Home lists the viewer's open tasks, the most pressing
 * first, and a client's page lists the team's tasks about the client and adds one for it.
 */

const SUFFIX = Date.now().toString(36);

async function open(browser: Browser, width = 1440, height = 900) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  await signIn(page, E2E_ADMIN);
  return { context, page };
}

async function me(page: Page): Promise<SessionResponse["user"]> {
  const response = await page.request.get(`${API_URL}/v1/auth/me`);
  expect(response.ok(), await response.text()).toBe(true);
  return ((await response.json()) as SessionResponse).user;
}

function column(page: Page, label: string) {
  return page.getByRole("region", { name: new RegExp(`^${label}, \\d+ tasks?$`) });
}

function tasksTab(page: Page) {
  return primaryNav(page).getByRole("link", { name: /^Tasks/ });
}

test("Tasks is a main tab, counts my open tasks, and a task goes from To do to Done", async ({
  browser,
}) => {
  const { context, page } = await open(browser);
  try {
    // A task given to the viewer, as a teammate would give it (the board's own API).
    const viewer = await me(page);
    const title = `Send the November report ${SUFFIX}`;
    const created = await page.request.post(`${API_URL}/v1/team-tasks`, {
      data: { title, assigneeId: viewer.id, priority: "HIGH" },
      headers: { origin: WEB_URL },
    });
    expect(created.status(), await created.text()).toBe(201);
    const given = (await created.json()) as TeamTaskCardDto;
    const mention = await page.request.post(`${API_URL}/v1/team-tasks`, {
      data: { title: `Follow up on #${given.number} ${SUFFIX}` },
      headers: { origin: WEB_URL },
    });
    expect(mention.status(), await mention.text()).toBe(201);

    // The tab sits beside EnmoLab and counts the viewer's open tasks.
    await page.goto("/home");
    await expect(tasksTab(page)).toBeVisible();
    await expect(tasksTab(page)).toHaveAccessibleName(/^Tasks\s*, 1 waiting on you$/);

    // Home lists it under "Your tasks"; the row opens the board on that task.
    const yours = page.getByRole("region", { name: "Your tasks" });
    await expect(yours.getByRole("link", { name: new RegExp(`#${given.number}`) })).toContainText(
      title,
    );
    await expect(yours).toContainText("To do");
    await expect(yours).not.toContainText("Follow up on");

    // The row opens the task itself, over the board narrowed to it alone (not to the one that
    // mentions its number).
    await yours.getByRole("link", { name: new RegExp(`#${given.number}`) }).click();
    await expect(page).toHaveURL(new RegExp(`/tasks\\?q=%23${given.number}&task=${given.id}$`));
    await expect(page.getByRole("dialog").getByLabel("Title")).toHaveValue(title);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(new RegExp(`/tasks\\?q=%23${given.number}$`));
    await expect(page.getByLabel("Search tasks")).toHaveValue(`#${given.number}`);
    await expect(column(page, "To do")).toHaveAccessibleName("To do, 1 task");
    await expect(column(page, "To do")).toContainText(title);

    await page.goto("/home");
    await tasksTab(page).click();
    await expect(page).toHaveURL(/\/tasks$/);
    await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
    await expect(tasksTab(page)).toHaveAttribute("aria-current", "page");

    // The board is the partner's board: four columns, the task in To do.
    for (const label of ["To do", "In progress", "Waiting for approval", "Done"]) {
      await expect(column(page, label)).toBeVisible();
    }
    await expect(column(page, "To do")).toContainText(title);

    // Added on the board itself, with just a title.
    const quick = `Check the Arabic captions ${SUFFIX}`;
    await column(page, "In progress")
      .getByRole("button", { name: "Add a task to In progress" })
      .click();
    await page.getByLabel("New task in In progress").fill(quick);
    await page.getByLabel("New task in In progress").press("Enter");
    await expect(column(page, "In progress")).toContainText(quick);

    // Ticking the given task done moves it to Done, and the tab's count clears.
    await page.getByRole("button", { name: `Mark #${given.number} done` }).click();
    await expect(column(page, "Done")).toContainText(title);
    await expect(column(page, "To do")).not.toContainText(title);
    await expect(tasksTab(page)).toHaveText("Tasks");
    await expect(tasksTab(page)).toHaveAccessibleName("Tasks");
    await page.goto("/home");
    await expect(page.getByRole("region", { name: "Your tasks" })).toContainText(
      "Nothing on your list. A task a teammate gives you shows up here.",
    );
  } finally {
    await context.close();
  }
});

test("a client's page lists the team's tasks about it and adds one for it", async ({ browser }) => {
  const { context, page } = await open(browser);
  try {
    const name = `Qahwa House ${SUFFIX}`;
    const made = await page.request.post(`${API_URL}/v1/clients`, {
      data: { name },
      headers: { origin: WEB_URL },
    });
    expect(made.ok(), await made.text()).toBe(true);
    const client = (await made.json()) as { id: string };
    const general = `Water the office plants ${SUFFIX}`;
    const other = await page.request.post(`${API_URL}/v1/team-tasks`, {
      data: { title: general },
      headers: { origin: WEB_URL },
    });
    expect(other.status(), await other.text()).toBe(201);

    await page.goto(`/clients/${client.id}`);
    const section = page.getByRole("region", { name: "Tasks" });
    await expect(section).toContainText(`No open tasks for ${name}.`);

    const words = `Book the photographer ${SUFFIX}`;
    await section.getByLabel(`New task for ${name}`).fill(words);
    await section.getByRole("button", { name: "Add", exact: true }).click();
    await expect(section.getByRole("link", { name: new RegExp(words) })).toContainText(
      "Unassigned",
    );
    await expect(section.getByLabel(`New task for ${name}`)).toHaveValue("");

    // On the board it is the client's, in To do, and the board link keeps the client filter.
    await section.getByRole("link", { name: "Open the board" }).click();
    await expect(page).toHaveURL(new RegExp(`/tasks\\?client=${client.id}$`));
    await expect(column(page, "To do")).toContainText(words);
    await expect(column(page, "To do")).toContainText(name);
    await expect(page.getByLabel("Client", { exact: true })).toHaveValue(client.id);
    await expect(column(page, "To do")).not.toContainText(general);
  } finally {
    await context.close();
  }
});

test("at phone width the board shows one column at a time and the Tasks tab is in the bottom bar", async ({
  browser,
}) => {
  const { context, page } = await open(browser, 390, 844);
  try {
    await page.goto("/tasks");
    await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
    await expect(column(page, "To do")).toBeVisible();
    await expect(column(page, "Done")).toBeHidden();
    await page
      .getByRole("group", { name: "Column" })
      .getByRole("button", { name: /Done$/ })
      .click();
    await expect(column(page, "Done")).toBeVisible();
    await expect(column(page, "To do")).toBeHidden();
    await expect(tasksTab(page)).toHaveAttribute("aria-current", "page");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    // The "whose tasks" switch keeps each label on one line.
    for (const label of ["Everyone", "My tasks", "Assigned by me"]) {
      const button = page
        .getByRole("group", { name: "Whose tasks" })
        .getByRole("button", { name: new RegExp(`^${label}`) });
      const lines = await button.evaluate((element) => {
        const text = [...element.childNodes].find((node) => node.nodeType === Node.TEXT_NODE);
        if (!text) return 0;
        const range = document.createRange();
        range.selectNodeContents(text);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      });
      expect(lines, label).toBe(1);
    }
  } finally {
    await context.close();
  }
});
