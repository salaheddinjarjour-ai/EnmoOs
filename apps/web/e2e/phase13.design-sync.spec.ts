import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type {
  ApplyDesignResponse,
  ApprovalListResponse,
  AssetDetailDto,
  CampaignDto,
  ClientDto,
  DesignArtifactDto,
  DesignArtifactListResponse,
  DesignApprovalEffect,
  PostListResponse,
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
import { API_URL, DESIGN_DAEMON_PORT, E2E_ADMIN, WEB_URL } from "./env";
import {
  designProjectIdFor,
  FakeDesignDaemon,
  fakeWorkspaceHeading,
  solidPng,
} from "./fake-design";
import { signIn, toast } from "./helpers";

/*
 * Designs back into EnmoLab (full experience plan, milestone 6), against the real API and gateway
 * and the fake OpenDesign of e2e/fake-design.ts, with files the test puts in the client's project.
 *
 * A one-post campaign is brought to approval first (mock model, mock pictures), so there is a
 * Visual Director's take to replace. Then: the Design view's "Bring into EnmoLab" lists the
 * project's files (never ENMO's own brand file, folders, or the daemon's disk paths); a picture
 * comes in as an exact private copy, opens as a draft whose preview really loads, and the list
 * marks it as in EnmoLab. From the Lab's "From Design" shelf it becomes the next version of the
 * post's shot, after a step that says what will happen; the toast says what it did to approval;
 * the asset drawer shows the new version as brought in from Design, never as a render; the round
 * that was open on v1 is cancelled, the next one opens on v2 after the Adapter's cut and QA, and
 * the approval preview shows v2's picture. A square picture can't be chosen for the 9:16 shot (it
 * says why) and is set aside; a choice that went stale meanwhile is refused in the server's own
 * words. A page stays a Design file, download only; a video comes in as a new video. On a phone the
 * list is a modal sheet over the page and still works.
 */

test.describe.configure({ mode: "serial" });

const CLIENT = "Sync Cafe";
const BRIEF = `Spring campaign for ${CLIENT}: 1 static on Instagram, March 1–30, push the iced line`;
/** The plan is one Manager call; then copy, the shot, its render and review, the cuts and QA. */
const PLAN_TIMEOUT = 60_000;
const PIPELINE_TIMEOUT = 150_000;
const PHONE = { width: 390, height: 844 } as const;

const STORY = { path: "social/spring-story.png", name: "spring-story.png" } as const;
const STORY_BYTES = solidPng(90, 160, [38, 92, 70]);
const SECOND = { path: "social/spring-story-b.png", name: "spring-story-b.png" } as const;
const SECOND_BYTES = solidPng(90, 160, [52, 104, 84]);
const THIRD = { path: "social/spring-story-c.png", name: "spring-story-c.png" } as const;
const THIRD_BYTES = solidPng(180, 320, [30, 80, 64]);
const SQUARE = { path: "square.png", name: "square.png" } as const;
const SQUARE_BYTES = solidPng(64, 64, [120, 74, 40]);
const VIDEO = { path: "teaser.mp4", name: "teaser.mp4" } as const;
const VIDEO_BYTES = readFileSync(
  path.resolve(import.meta.dirname, "../../api/test/fixtures/design/portrait-faststart.mp4"),
);
const PAGE = { path: "landing.html", name: "landing.html" } as const;
const PAGE_BYTES = Buffer.from(
  "<!doctype html><title>Spring</title><h1>Iced, all spring</h1>",
  "utf8",
);
const EMPTY = { path: "empty.png", name: "empty.png" } as const;

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const short = (bytes: Buffer) => `sha256 ${sha256(bytes).slice(0, 12)}…`;

/** What the toast says each approval outcome did (design-sync-model.ts, applyOutcome). */
function outcomeLine(approval: DesignApprovalEffect, ref: string, version: number): string {
  switch (approval) {
    case "reopened":
      return `${ref} is back in approval, on v${version}.`;
    case "recut":
      return `${ref}'s platform versions are being cut again from v${version}; approval opens after.`;
    case "revision":
      return `The Adapter cuts ${ref}'s platform versions again, and QA opens the next approval round.`;
    case "none":
      return `v${version} is now current.`;
  }
}

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const shared: {
  state?: StorageState;
  clientId?: string;
  campaignId?: string;
  postRef?: string;
  takeId?: string;
  takeUrl?: string;
  adminName?: string;
  usedAssetId?: string;
} = {};
const daemon = new FakeDesignDaemon(DESIGN_DAEMON_PORT);

test.beforeAll(async () => {
  await daemon.start();
});

test.afterAll(async ({ browser }) => {
  await daemon.stop();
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
  if (!shared.state || !shared.clientId || !shared.postRef) {
    throw new Error("The first test didn't leave a signed-in session and a post in approval");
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

async function postsOf(page: Page) {
  const { items } = await apiGet<PostListResponse>(page, "/posts", {
    campaignId: shared.campaignId!,
  });
  return items;
}

/** The Design view with the client's (fake) workspace open in its frame. */
async function openDesign(page: Page) {
  const id = shared.clientId!;
  await page.goto(`/lab?client=${id}&view=design`);
  await expect(
    page
      .frameLocator(`iframe[title="Design workspace for ${CLIENT}"]`)
      .getByRole("heading", { name: fakeWorkspaceHeading(designProjectIdFor(id)) }),
  ).toBeVisible();
}

function toggle(page: Page): Locator {
  return page.getByRole("button", { name: "Bring into EnmoLab", exact: true });
}

/** The file list: a region beside the workspace, or a modal sheet on a narrow screen. */
function panel(page: Page): Locator {
  return page
    .getByRole("complementary", { name: "Bring into EnmoLab" })
    .or(page.getByRole("dialog", { name: "Bring into EnmoLab" }));
}

function row(page: Page, name: string): Locator {
  return panel(page)
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
}

function draft(page: Page, name: string): Locator {
  return page.getByRole("dialog", { name });
}

function shelf(page: Page): Locator {
  return page.getByRole("region", { name: "From Design", exact: true });
}

/** Opens the file list and brings a file in; the draft dialog opens on it. */
async function bringIn(page: Page, file: { name: string }, again = false): Promise<Locator> {
  if ((await panel(page).count()) === 0) await toggle(page).click();
  const label = `${again ? "Bring in again" : "Bring in"} ${file.name}`;
  await row(page, file.name).getByRole("button", { name: label, exact: true }).click();
  const dialog = draft(page, file.name);
  await expect(dialog).toBeVisible();
  return dialog;
}

async function sideways(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

test("a one-post campaign reaches approval with the Visual Director's take", async ({ page }) => {
  test.setTimeout(PLAN_TIMEOUT + PIPELINE_TIMEOUT + 60_000);
  await signIn(page, E2E_ADMIN);
  const headers = { origin: WEB_URL };
  const created = await page.request.post(`${API_URL}/v1/clients`, {
    data: { name: CLIENT, brandVoice: "Calm, green and plain. Iced drinks first." },
    headers,
  });
  expect(created.ok(), await created.text()).toBe(true);
  shared.clientId = ((await created.json()) as ClientDto).id;
  shared.state = await page.context().storageState();
  shared.adminName = (await apiGet<SessionResponse>(page, "/auth/me")).user.name;

  // A brief that says everything, so the Manager plans without a question; the plan is approved.
  const campaign = await page.request.post(`${API_URL}/v1/campaigns`, {
    data: { clientId: shared.clientId, message: BRIEF },
    headers,
  });
  expect(campaign.ok(), await campaign.text()).toBe(true);
  shared.campaignId = ((await campaign.json()) as CampaignDto).id;
  let graphId = "";
  await expect
    .poll(
      async () => {
        const latest = (await apiGet<CampaignDto>(page, `/campaigns/${shared.campaignId!}`))
          .latestGraph;
        graphId = latest?.status === "PROPOSED" ? latest.id : "";
        return graphId;
      },
      { timeout: PLAN_TIMEOUT, intervals: [1_000] },
    )
    .not.toBe("");
  const approved = await page.request.post(`${API_URL}/v1/task-graphs/${graphId}/approve`, {
    headers,
  });
  expect(approved.ok(), await approved.text()).toBe(true);

  // The post reaches approval with its current take, a 9:16 master.
  await expect
    .poll(
      async () =>
        (await postsOf(page)).map(
          (post) =>
            `${post.status} ${post.currentAssets.length > 0 && post.currentAssets.every((take) => take.status === "READY")}`,
        ),
      { timeout: PIPELINE_TIMEOUT, intervals: [2_000] },
    )
    .toEqual(["PENDING_APPROVAL true"]);
  const [post] = await postsOf(page);
  shared.postRef = post!.ref;
  shared.takeId = post!.currentAssets[0]!.id;
  const take = await apiGet<AssetDetailDto>(page, `/assets/${shared.takeId}`);
  shared.takeUrl = take.url ?? undefined;
  expect(take.role).toBe("SHOT");
  expect(take.params.shot?.aspectRatio).toBe("9:16");
  expect(take.version).toBe(1);

  // What someone made in the client's design project.
  const projectId = designProjectIdFor(shared.clientId);
  const now = Date.now();
  daemon.addFile(projectId, STORY.path, STORY_BYTES, { mime: "image/png", mtime: now + 0.5 });
  daemon.addFile(projectId, SQUARE.path, SQUARE_BYTES, { mime: "image/png", mtime: now - 1e3 });
  daemon.addFile(projectId, VIDEO.path, VIDEO_BYTES, { mime: "video/mp4", mtime: now - 2e3 });
  daemon.addFile(projectId, PAGE.path, PAGE_BYTES, { mime: "text/html", mtime: now - 3e3 });
  daemon.addFile(projectId, EMPTY.path, Buffer.alloc(0), { mime: "image/png", mtime: now - 4e3 });
  daemon.addFile(projectId, ".history/old.png", STORY_BYTES, { mime: "image/png", mtime: now });
});

test("the project's files are listed as they are, and a picture comes in as an exact private copy", async ({
  browser,
  request,
}) => {
  const { context, page } = await open(browser);
  try {
    const listed: string[] = [];
    page.on("response", (response) => {
      if (/\/design\/files$/.test(new URL(response.url()).pathname)) {
        void response.text().then(
          (text) => listed.push(text),
          () => undefined,
        );
      }
    });
    await openDesign(page);
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
    await expect(panel(page).getByRole("heading", { name: "Bring into EnmoLab" })).toBeFocused();
    await expect(panel(page)).toContainText(
      "Bringing a file in copies it exactly as it is now. Later changes in OpenDesign don't change ENMO's copy",
    );

    // The project's own files, newest first: not ENMO's brand file, not hidden history, no folders.
    const files = panel(page).getByRole("list", { name: "Files in the design project" });
    await expect(files.getByRole("listitem")).toHaveCount(5);
    for (const name of [STORY.name, SQUARE.name, VIDEO.name, PAGE.name, EMPTY.name]) {
      await expect(row(page, name)).toHaveCount(1);
    }
    await expect(files.getByRole("listitem").first()).toContainText(STORY.name);
    await expect(panel(page)).not.toContainText("ENMO-BRAND.md");
    await expect(panel(page)).not.toContainText("old.png");
    await expect(row(page, STORY.name)).toContainText("social");
    await expect(row(page, STORY.name)).toContainText("Picture");
    await expect(row(page, VIDEO.name)).toContainText("Video");
    await expect(row(page, PAGE.name)).toContainText("File");
    // A file that can't come in says why, and has no button.
    await expect(row(page, EMPTY.name)).toContainText("It's empty.");
    await expect(row(page, EMPTY.name).getByRole("button")).toHaveCount(0);
    // Where the daemon keeps the files never reaches the page.
    await expect.poll(() => listed.length).toBeGreaterThan(0);
    expect(listed.join("\n")).not.toContain("localPath");
    expect(listed.join("\n")).not.toContain("/home/od");

    // Bring the picture in: the draft opens on ENMO's copy, which really loads.
    const dialog = await bringIn(page, STORY);
    await expect(dialog).toContainText("Draft · not used yet");
    const preview = dialog.getByRole("img", { name: `${STORY.name}, as brought in from Design` });
    await expect
      .poll(() =>
        preview.evaluate((element) => {
          const img = element as HTMLImageElement;
          return img.complete ? [img.naturalWidth, img.naturalHeight] : null;
        }),
      )
      .toEqual([90, 160]);
    await expect(dialog).toContainText(`In OpenDesign${STORY.path}`);
    await expect(dialog).toContainText("90×160");
    await expect(dialog).toContainText(`The exact copy ENMO holds${short(STORY_BYTES)}`);
    await expect(dialog).toContainText(shared.adminName!);
    await expect(dialog).not.toContainText(/approved/i);
    await expect(dialog.getByRole("link", { name: "Download" })).toHaveAttribute(
      "href",
      /\/v1\/design\/artifacts\/[^/]+\/file\?download=1$/,
    );
    // The dialog keeps the focus inside it.
    for (let step = 0; step < 3; step += 1) await page.keyboard.press("Tab");
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);

    // Escape closes it; the list now has the file as in EnmoLab.
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(row(page, STORY.name)).toContainText("In EnmoLab");
    await expect(
      row(page, STORY.name).getByRole("button", { name: `Bring in again ${STORY.name}` }),
    ).toBeVisible();

    // The copy is exact, and private: signed-in members only.
    const { items } = await apiGet<DesignArtifactListResponse>(
      page,
      `/clients/${shared.clientId!}/design/artifacts`,
    );
    const copy = items.find((item) => item.path === STORY.path);
    expect(copy).toMatchObject({ status: "STAGED", digest: sha256(STORY_BYTES), width: 90 });
    const signedIn = await page.request.get(`${API_URL}${copy!.fileUrl!}`);
    expect(signedIn.status()).toBe(200);
    expect(Buffer.compare(await signedIn.body(), STORY_BYTES)).toBe(0);
    const anonymous = await request.get(`${API_URL}${copy!.fileUrl!}`);
    expect(anonymous.status()).toBe(401);
  } finally {
    await context.close();
  }
});

test("from the Lab's shelf, the picture becomes the next version of the post's shot and the post goes back to approval", async ({
  browser,
}) => {
  test.setTimeout(PIPELINE_TIMEOUT);
  const { context, page } = await open(browser);
  try {
    const ref = shared.postRef!;
    await page.goto(`/lab?client=${shared.clientId!}`);
    await expect(shelf(page)).toBeVisible();
    // The round open now is on v1.
    const [before] = await postsOf(page);
    const firstRound = before!.currentApproval!;
    expect(firstRound).toMatchObject({ round: 1, status: "PENDING" });
    const pending = () =>
      apiGet<ApprovalListResponse>(page, "/approvals", { campaignId: shared.campaignId! });
    expect((await pending()).items.map((round) => round.id)).toEqual([firstRound.id]);

    const card = shelf(page).getByRole("listitem").filter({ hasText: STORY.name });
    await expect(card).toContainText("Draft · not used yet");
    await card.getByRole("button", { name: `Open ${STORY.name}` }).click();
    const dialog = draft(page, STORY.name);
    await expect(dialog).toBeVisible();

    // Choose what it replaces: the post's current shot.
    await dialog.getByRole("button", { name: "Use as the next version of…" }).click();
    const shots = dialog.getByRole("list", { name: "Shots of posts" });
    const target = shots.getByRole("button", { name: new RegExp(`^${ref} · .+ · v1`) });
    await expect(target).toHaveCount(1);
    await target.click();
    await expect(dialog.getByRole("note")).toHaveText(
      `Makes it v2 of ${ref}'s shot. ${ref} goes back to approval.`,
    );

    const answer = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && /\/apply$/.test(new URL(response.url()).pathname),
    );
    await dialog.getByRole("button", { name: "Use it", exact: true }).click();
    const applied = await answer;
    expect(applied.status(), await applied.text()).toBe(200);
    const body = (await applied.json()) as ApplyDesignResponse;
    expect(body.artifact).toMatchObject({ status: "APPLIED", asset: { version: 2 } });
    // A post in a plan: the Adapter cuts its platform versions again and QA opens the next round.
    expect(body.approval).toBe("revision");
    shared.usedAssetId = body.artifact.asset!.id;
    const appliedAt = body.artifact.appliedAt!;
    // The round that was open on v1 is over at once: no approval of v1 counts for v2.
    const [after] = await postsOf(page);
    if (after!.currentApproval?.id === firstRound.id) {
      expect(after!.currentApproval.status).toBe("CANCELLED");
    }
    await expect(toast(page, `Now v2 of ${ref}'s shot`)).toBeVisible();
    await expect(toast(page, outcomeLine(body.approval, ref, 2))).toBeVisible();
    await expect(dialog).toContainText("In use as v2");
    await expect(card).toContainText(`In use · v2 of ${ref}'s shot`);

    // The version it became, in the asset drawer: brought in from Design, never a render.
    await dialog.getByRole("button", { name: "Open v2", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`asset=${shared.usedAssetId}`));
    const drawer = page.getByRole("dialog").filter({ hasText: "Brought in from Design" });
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText(`In OpenDesign${STORY.path}`);
    await expect(drawer).toContainText(`Exact copy${short(STORY_BYTES)}`);
    await expect(drawer).toContainText(`Brought in by${shared.adminName!}`);
    await expect(drawer).toContainText("OpenDesign");
    await expect(drawer).toContainText(
      "Made in Design, so the Visual Director doesn't review it. The post's approval covers this exact version.",
    );
    await expect(drawer.getByRole("list", { name: "Revision chat" })).toContainText(
      `Brought v2 in from Design: ${STORY.path}`,
    );
    await expect(
      drawer.getByRole("button", { name: /v2, current, ready, brought in from Design/ }),
    ).toBeVisible();
    await expect(drawer.getByRole("link", { name: "Design", exact: true })).toHaveAttribute(
      "href",
      `/lab?client=${shared.clientId!}&view=design`,
    );
    await expect(drawer).not.toContainText("Stand-in");
    await expect(drawer).not.toContainText("Placeholder");

    // What the API holds: v2 is current, made of exactly those bytes, and the post's next
    // approval round is on it.
    const used = await apiGet<AssetDetailDto>(page, `/assets/${shared.usedAssetId}`);
    expect(used).toMatchObject({
      version: 2,
      isCurrent: true,
      provider: "opendesign",
      width: 90,
      height: 160,
      createdBy: { name: shared.adminName! },
      params: { origin: "design", design: { path: STORY.path, digest: sha256(STORY_BYTES) } },
    });
    expect(used.lineage.versions.map((version) => version.version)).toEqual([1, 2]);

    // The next round opens on v2, after the apply, and the one on v1 is no longer pending.
    await expect
      .poll(
        async () =>
          (await pending()).items.map(
            (round) =>
              `${round.id === firstRound.id ? "first" : "next"} round ${round.round} on ${round.post.currentAssets.map((take) => take.id).join(",")} ${round.createdAt > appliedAt ? "after" : "before"} the apply`,
          ),
        { timeout: 90_000, intervals: [2_000] },
      )
      .toEqual([`next round 2 on ${shared.usedAssetId} after the apply`]);
    const [post] = await postsOf(page);
    expect(post!.status).toBe("PENDING_APPROVAL");
    expect(post!.currentApproval).toMatchObject({ round: 2, status: "PENDING" });
    expect(post!.currentApproval!.id).not.toBe(firstRound.id);

    // What the approver sees is v2's picture, never v1's.
    await page.goto("/approvals");
    const main = page.locator("main");
    const shown = main.locator(`img[src="${used.url!}"]`);
    await expect(shown.first()).toBeVisible();
    await expect
      .poll(() =>
        shown.evaluateAll((images) =>
          images.some((image) => (image as HTMLImageElement).naturalWidth === 90),
        ),
      )
      .toBe(true);
    await expect(main.locator(`img[src="${shared.takeUrl!}"]`)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("a picture of another shape can't be chosen for the 9:16 shot, and a choice gone stale is refused in the server's words", async ({
  browser,
}) => {
  const { context, page } = await open(browser);
  try {
    const ref = shared.postRef!;
    const id = shared.clientId!;
    const headers = { origin: WEB_URL };
    await openDesign(page);

    // A square picture: the 9:16 shot is shown, but can't be chosen, and says why.
    const dialog = await bringIn(page, SQUARE);
    await expect(dialog).toContainText("64×64");
    await dialog.getByRole("button", { name: "Use as the next version of…" }).click();
    const shot = dialog
      .getByRole("list", { name: "Shots of posts" })
      .getByRole("button", { name: new RegExp(`^${ref} · .+ · v2`) });
    await expect(shot).toBeDisabled();
    await expect(shot).toContainText("Made at 64×64; this shot is 9:16");

    // Set aside: ENMO's copy goes, the file in OpenDesign stays.
    await dialog.getByRole("button", { name: "Back", exact: true }).click();
    await dialog.getByRole("button", { name: "Set aside", exact: true }).click();
    await expect(dialog.getByRole("note")).toHaveText(
      `ENMO's copy of ${SQUARE.name} is removed. The file in OpenDesign stays as it is.`,
    );
    await dialog.getByRole("button", { name: "Set aside", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, "Set aside")).toBeVisible();
    await expect(row(page, SQUARE.name)).not.toContainText("In EnmoLab");
    await expect(
      row(page, SQUARE.name).getByRole("button", { name: `Bring in ${SQUARE.name}`, exact: true }),
    ).toBeVisible();
    const { items } = await apiGet<DesignArtifactListResponse>(
      page,
      `/clients/${id}/design/artifacts`,
    );
    expect(items.map((item) => item.path)).not.toContain(SQUARE.path);
    expect(daemon.projectFiles.get(designProjectIdFor(id))?.has(SQUARE.path)).toBe(true);

    // Two more 9:16 pictures appear in the project.
    daemon.addFile(designProjectIdFor(id), SECOND.path, SECOND_BYTES, { mime: "image/png" });
    daemon.addFile(designProjectIdFor(id), THIRD.path, THIRD_BYTES, { mime: "image/png" });
    await panel(page).getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(row(page, SECOND.name)).toBeVisible();

    // One is chosen for v2 here...
    const second = await bringIn(page, SECOND);
    await second.getByRole("button", { name: "Use as the next version of…" }).click();
    await second
      .getByRole("list", { name: "Shots of posts" })
      .getByRole("button", { name: new RegExp(`^${ref} · .+ · v2`) })
      .click();
    await expect(second.getByRole("note")).toHaveText(
      `Makes it v3 of ${ref}'s shot. ${ref} goes back to approval.`,
    );

    // ...while someone else uses the other one on v2 first.
    const brought = await page.request.post(`${API_URL}/v1/clients/${id}/design/artifacts`, {
      data: { path: THIRD.path },
      headers,
    });
    expect(brought.status(), await brought.text()).toBe(201);
    const third = (await brought.json()) as DesignArtifactDto;
    const used = await page.request.post(`${API_URL}/v1/design/artifacts/${third.id}/apply`, {
      data: { as: "version", assetId: shared.usedAssetId! },
      headers,
    });
    expect(used.status(), await used.text()).toBe(200);
    expect(((await used.json()) as ApplyDesignResponse).artifact.asset?.version).toBe(3);

    // "Use it" now asks for a version that isn't current: the server's own words, as given.
    await second.getByRole("button", { name: "Use it", exact: true }).click();
    await expect(second.getByRole("alert")).toHaveText(
      "v2 isn't the current version any more. Choose again.",
    );
    await expect(second).toContainText("Draft · not used yet");
  } finally {
    await context.close();
  }
});

test("a page stays a Design file to download, and a video comes in as a new video", async ({
  browser,
}) => {
  const { context, page } = await open(browser);
  try {
    await openDesign(page);

    // A page: download it or set it aside, nothing else.
    const file = await bringIn(page, PAGE);
    await expect(file).toContainText("Design file · download only");
    await expect(file.getByRole("button", { name: /^Use as/ })).toHaveCount(0);
    await expect(file.getByRole("button", { name: "Set aside", exact: true })).toBeVisible();
    await expect(file).toContainText("Only pictures and videos can be used in EnmoLab.");
    const link = file.getByRole("link", { name: "Download" });
    const href = (await link.getAttribute("href"))!;
    expect(href).toMatch(/\/v1\/design\/artifacts\/[^/]+\/file\?download=1$/);
    const saved = await page.request.get(href);
    expect(saved.status()).toBe(200);
    expect(saved.headers()["content-disposition"]).toMatch(/^attachment/);
    expect(Buffer.compare(await saved.body(), PAGE_BYTES)).toBe(0);
    await page.keyboard.press("Escape");
    await expect(file).toBeHidden();

    // A video: used as a new video of the client, on no post.
    const video = await bringIn(page, VIDEO);
    await expect(video).toContainText("108×192");
    const player = video.locator("video");
    await expect(player).toHaveAttribute("src", /\/v1\/design\/artifacts\/[^/]+\/file$/);
    await expect(video.locator("img")).toHaveCount(0);
    await video.getByRole("button", { name: "Use as a new video" }).click();
    await expect(video.getByRole("note")).toHaveText(
      `Adds it to EnmoLab as a new video of ${CLIENT}, v1. It's on no post, so nothing goes to approval.`,
    );
    await video.getByRole("button", { name: "Use it", exact: true }).click();
    await expect(toast(page, "Added as a new video")).toBeVisible();
    await expect(toast(page, "v1 is now current.")).toBeVisible();
    await expect(video).toContainText("In use as v1");
    await page.keyboard.press("Escape");

    // In the Lab: on the shelf, and not among the conversations' pictures.
    await page.goto(`/lab?client=${shared.clientId!}`);
    const card = shelf(page).getByRole("listitem").filter({ hasText: VIDEO.name });
    await expect(card).toContainText("In use · v1, a new video");
    await expect(card.locator("video")).toHaveCount(1);
    await expect(card.locator("img")).toHaveCount(0);
    await expect(shelf(page).getByRole("listitem").filter({ hasText: PAGE.name })).toContainText(
      "Design file · download only",
    );
    await expect(page.getByRole("region", { name: "From your conversations" })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("on a phone the file list is a sheet over the page, and it still brings files in", async ({
  browser,
}) => {
  const { context, page } = await open(browser, PHONE);
  try {
    await openDesign(page);
    await expect(toggle(page)).toBeInViewport();
    await toggle(page).click();
    const sheet = panel(page);
    await expect(sheet).toBeVisible();
    // A modal sheet: what is behind it, the workspace's frame included, can't be reached.
    await expect(sheet).toHaveAttribute("aria-modal", "true");
    expect(await sheet.evaluate((element) => element.matches(":modal"))).toBe(true);
    expect(
      await page.evaluate(() => {
        document.querySelector("iframe")?.focus();
        return document.activeElement?.tagName ?? null;
      }),
    ).not.toBe("IFRAME");
    for (let step = 0; step < 4; step += 1) await page.keyboard.press("Tab");
    expect(await sheet.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    const box = (await sheet.boundingBox())!;
    expect(box.x).toBeLessThanOrEqual(1);
    expect(box.width).toBeGreaterThanOrEqual(PHONE.width - 1);
    expect(box.y + box.height).toBeGreaterThanOrEqual(PHONE.height - 1);
    expect(await sideways(page)).toBe(0);
    await expect(sheet.getByRole("button", { name: "Close the file list" })).toBeInViewport();

    // The picture already used: bringing it in again makes a fresh draft of the same bytes, so
    // they can be used once more (the copy in use stays in its version's history).
    const again = row(page, STORY.name).getByRole("button", {
      name: `Bring in again ${STORY.name}`,
    });
    await again.scrollIntoViewIfNeeded();
    await expect(again).toBeInViewport();
    await again.click();
    const dialog = draft(page, STORY.name);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Draft · not used yet");
    await expect(dialog).toContainText(`The exact copy ENMO holds${short(STORY_BYTES)}`);
    const frame = (await dialog.boundingBox())!;
    expect(frame.x).toBeGreaterThanOrEqual(0);
    expect(frame.x + frame.width).toBeLessThanOrEqual(PHONE.width);
    const use = dialog.getByRole("button", { name: "Use as the next version of…" });
    await use.scrollIntoViewIfNeeded();
    await expect(use).toBeInViewport();
    const { items } = await apiGet<DesignArtifactListResponse>(
      page,
      `/clients/${shared.clientId!}/design/artifacts`,
    );
    expect(
      items
        .filter((item) => item.path === STORY.path)
        .map((item) => item.status)
        .sort(),
    ).toEqual(["APPLIED", "STAGED"]);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Escape closes the sheet too, and the toggle has the focus back.
    await again.focus();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(toggle(page)).toBeFocused();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    expect(await sideways(page)).toBe(0);
  } finally {
    await context.close();
  }
});
