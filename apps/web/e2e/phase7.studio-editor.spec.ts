import { expect, test, type Page } from "@playwright/test";
import type { ClientListResponse, PostDto, PostListResponse } from "@enmo/shared";
import { API_URL, E2E_ADMIN } from "./env";
import { briefFor, primaryNav, signIn, toast } from "./helpers";

/*
 * The editor in EnmoLab's Studio (docs/ROADMAP_2026-10.md item 1), on the mock pipeline: one
 * brief makes a reel the Visual Director composes; in the Studio a caption line is rewritten on
 * the canvas and a scene made longer on the timeline, the Player and the timeline follow the draft
 * before anything renders, Save re-cuts the platform cut in place (no agent runs), the Versions
 * panel lists the saved cut as current, and the team's version restores.
 */

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1536, height: 1100 } });

const CLIENT = "Dune Dates";
const BRIEF = `Launch campaign for ${CLIENT}: 1 reel on Instagram, next 2 weeks, the new medjool box`;
const PIPELINE_TIMEOUT = 120_000;
const NEW_LINE = "Sweet bites";

async function apiGet<T>(page: Page, path: string, params?: Record<string, string>): Promise<T> {
  const response = await page.request.get(`${API_URL}/v1${path}`, { params });
  expect(response.ok(), `GET ${path} → ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}

async function reelPost(page: Page, campaignId: string): Promise<PostDto> {
  const { items } = await apiGet<PostListResponse>(page, "/posts", { campaignId });
  const reel = items.find((post) => post.type === "REEL");
  expect(reel, "the campaign has a reel").toBeTruthy();
  return reel!;
}

test("a caption and a scene length edited in the Studio render as the new cut, and a version restores", async ({
  page,
}) => {
  test.setTimeout(PIPELINE_TIMEOUT * 3);
  await signIn(page, E2E_ADMIN);

  // One reel, through the mock pipeline to approval.
  await primaryNav(page).getByRole("link", { name: "Clients" }).click();
  await page.waitForURL(/\/clients/);
  await page.getByRole("button", { name: "New client" }).click();
  const dialog = page.getByRole("dialog", { name: "New client" });
  await dialog.getByLabel("Name").fill(CLIENT);
  await dialog.getByText("More details").click();
  await dialog.getByLabel("Brand voice").fill("Generous, sunlit and unhurried.");
  await dialog.getByRole("button", { name: "Create client" }).click();
  await expect(toast(page, `${CLIENT} added`)).toBeVisible();
  const { items: clients } = await apiGet<ClientListResponse>(page, "/clients");
  expect(clients.some((candidate) => candidate.name === CLIENT)).toBe(true);

  await primaryNav(page).getByRole("link", { name: "Brief", exact: true }).click();
  const composer = await briefFor(page, CLIENT);
  await composer.fill(BRIEF);
  await composer.press("Enter");
  await expect(page).toHaveURL(/\/brief\/[^/]+$/);
  const campaignId = decodeURIComponent(new URL(page.url()).pathname.split("/").at(-1)!);
  const plan = page.getByRole("region", { name: "Plan v1" });
  await expect(plan).toContainText("Awaiting approval", { timeout: PIPELINE_TIMEOUT });
  await plan.getByRole("button", { name: "Start making it" }).click();
  await expect(toast(page, "Plan approved")).toBeVisible();
  await expect(page.getByText(/ready for you\./)).toBeVisible({
    timeout: PIPELINE_TIMEOUT,
  });

  const before = await reelPost(page, campaignId);
  expect(before.status).toBe("PENDING_APPROVAL");
  const variant = before.variants[0]!;
  expect(variant.design, "the Visual Director composed the reel").toBeTruthy();
  const firstScene = before.copy!.script!.scenes[0]!;
  const firstCard = variant.design!.spec.scenes[0]!.cards[0];
  expect(firstCard, "scene 1 carries a caption card").toBeTruthy();
  const newLength = Math.round((firstScene.durationSec + 0.5) * 10) / 10;

  // The Studio opens on the Design panel with the reel playing live and the timeline under it.
  await page.goto(`/lab/studio/${encodeURIComponent(before.id)}`);
  await expect(page.getByRole("tab", { name: "Design" })).toHaveAttribute("aria-selected", "true");
  const player = page.getByRole("group", { name: /motion preview$/ });
  await expect(player).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Designed", { exact: true })).toBeVisible();
  const timeline = page.getByRole("region", { name: "Timeline" });
  await expect(
    timeline.getByRole("button", { name: `Scene 1, ${firstScene.durationSec.toFixed(1)} s` }),
  ).toBeVisible();

  // The card picked on the timeline is edited on the canvas; the timeline shows the new words.
  await timeline.getByRole("button", { name: /^Scene 1 card 1:/ }).click();
  const line = page.getByRole("textbox", { name: "Scene 1 card 1 line 1" });
  await expect(line).toBeVisible();
  await line.fill(NEW_LINE);
  await expect(timeline.getByRole("button", { name: `Scene 1 card 1: ${NEW_LINE}` })).toBeVisible();

  // Scene 1 half a second longer, from the timeline's length control: the strip follows at once.
  await timeline.getByRole("button", { name: /^Scene 1, / }).click();
  const length = timeline.getByRole("spinbutton", { name: "Scene 1 length in seconds" });
  await length.fill(String(newLength));
  await expect(
    timeline.getByRole("button", { name: `Scene 1, ${newLength.toFixed(1)} s` }),
  ).toBeVisible();

  // Save: the cut renders again in place, with no agent call, and the Versions panel lists it.
  const unsaved = page.getByRole("region", { name: "Unsaved changes" });
  await expect(unsaved).toContainText("Save re-renders the cut in place.");
  await unsaved.getByRole("button", { name: "Save" }).click();
  await expect(toast(page, `${before.ref} saved`)).toBeVisible();
  await expect(page.getByText(/Rendering the new cut/)).toBeVisible({ timeout: 15_000 });

  await expect
    .poll(
      async () => {
        const post = await reelPost(page, campaignId);
        return post.currentApproval?.status === "PENDING" && post.currentApproval.round === 2
          ? post.variants[0]!.frames.every((frame) => frame.status === "READY")
          : false;
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  const after = await reelPost(page, campaignId);
  expect(after.humanEditCount).toBe(before.humanEditCount + 1);
  expect(after.copy!.script!.scenes[0]!.durationSec).toBe(newLength);
  expect(after.variants[0]!.design!.spec.scenes[0]!.cards[0]!.lines[0]!.text).toBe(NEW_LINE);
  expect(after.copy!.script!.scenes[0]!.overlayText).toContain(NEW_LINE);
  expect(
    after.variants[0]!.history.map((entry) => [entry.version, entry.source, entry.current]),
  ).toEqual([
    [2, "human", true],
    [1, "agent", false],
  ]);
  const tasksBefore = before.revision;
  expect(after.revision).toBe(tasksBefore);

  // The new cut is what the Studio shows: the status, the timeline and the version log. The
  // post's pictures are MockProvider's, so it waits for review as the test stand-ins it is.
  await expect(page.getByText("Test stand-ins, ready to review", { exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText("Ready for your review", { exact: true })).toHaveCount(0);
  await expect(
    timeline.getByRole("button", { name: `Scene 1, ${newLength.toFixed(1)} s` }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Versions" }).click();
  const log = page.getByRole("list", { name: "Version log" });
  await expect(log).toContainText("v2");
  await expect(log).toContainText("Current");
  await expect(log).toContainText("The team's cut");

  // Restoring the team's version saves it again as version 3 and renders once more.
  await log.getByRole("button", { name: "Restore version 1" }).click();
  await expect(toast(page, `${before.ref} restored`)).toBeVisible();
  await expect
    .poll(
      async () => {
        const post = await reelPost(page, campaignId);
        return post.currentApproval?.status === "PENDING" ? post.currentApproval.round : 0;
      },
      { timeout: 60_000 },
    )
    .toBe(3);
  const restored = await reelPost(page, campaignId);
  expect(restored.copy!.script!.scenes[0]!.durationSec).toBe(firstScene.durationSec);
  expect(restored.variants[0]!.design!.spec).toEqual(variant.design!.spec);
  expect(restored.variants[0]!.history[0]).toMatchObject({
    version: 3,
    source: "restore",
    current: true,
  });
  await expect(log).toContainText("Restored version 1", { timeout: 15_000 });
});
