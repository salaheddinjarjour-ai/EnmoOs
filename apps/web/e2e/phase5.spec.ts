import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import {
  FORMAT_PIXELS,
  PLATFORM_LABEL,
  TIKTOK_SCOPES,
  VARIANT_FORMAT_ASPECT_RATIO,
  variantFormat,
  type AssetListResponse,
  type CapabilitiesResponse,
  type ClientListResponse,
  type Platform,
  type PostDto,
  type PostListResponse,
  type PostVariantDto,
} from "@enmo/shared";
import { API_URL, E2E_ADMIN, WEB_URL } from "./env";
import { briefFor, primaryNav, scheduleAtOnce, signIn, toast } from "./helpers";

/*
 * Phase 5 exit, in the browser (DESIGN "Phase 5 — Everywhere"): one brief produces posts for
 * Instagram, Facebook and TikTok, each in its native format, on the default pipeline
 * write → direct → adapt → qa with the mock LLM, MockProvider, the noop video assembler and dry-run
 * publishing (see playwright.config.ts). The Manager puts the carousel on all three platforms
 * (TikTok takes it in photo mode) and the TikTok on TikTok alone.
 *   - Every variant is cut at its platform's exact size (Instagram 4:5, Facebook 1:1, TikTok 9:16)
 *     and a carousel has one frame per slide on each of them.
 *   - The post drawer's variant tabs preview each platform at its native ratio (measured from the
 *     bounding boxes, ±2%); the carousel viewer steps through every slide by arrow, keyboard, dot
 *     and swipe; the TikTok video plays live in Remotion's Player with its scenes' overlays.
 *   - The top bar names the visual provider, the video assembler and TikTok's audit, and folds
 *     them into one badge on a narrow screen.
 *   - EnmoLab's Platform frames shelf shows the frames, grouped under the master each was cut from.
 *   - Approved, the posts publish themselves (the ENMO_E2E tick hook runs tick.publish at the last
 *     slot), and each platform's tab links its live post: the carousel has three LIVE links, one
 *     per platform, each with its "Test only" tag.
 *   - Connect TikTok (admin): what the server lacks, the callback's result, and a TikTok account
 *     showing SELF_ONLY and its tokens.
 *
 * The tests share one database and build on each other, so they run in order. The admin signs in
 * once (the API allows five sign-ins per email per minute, and earlier specs may have used some).
 */

test.describe.configure({ mode: "serial" });
// Wide enough for every runtime chip in the top bar (they fold away below 2xl).
test.use({ viewport: { width: 1536, height: 1100 } });

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const CLIENT = "Noor Bakery";
const BRIEF = `Launch campaign for ${CLIENT}: 1 carousel and 1 TikTok on Instagram, Facebook and TikTok, next 2 weeks, push the saffron croissant`;
/** Copy, shots, renders, reviews, the Adapter's cuts and QA for two posts. */
const PIPELINE_TIMEOUT = 120_000;
const DRY_RUN_URL = /^https:\/\/dryrun\.enmo\.marketing\//;
/** A preview's measured ratio may be off by this much (borders, sub-pixel layout). */
const RATIO_TOLERANCE = 0.02;

const shared: { state?: StorageState; clientId?: string; campaignId?: string } = {};

async function openAs(browser: {
  newContext(options: { storageState: StorageState }): Promise<BrowserContext>;
}): Promise<{ context: BrowserContext; page: Page }> {
  if (!shared.state || !shared.clientId || !shared.campaignId) {
    throw new Error("An earlier test didn't leave a signed-in session, a client and a campaign");
  }
  const context = await browser.newContext({ storageState: shared.state });
  return { context, page: await context.newPage() };
}

async function apiGet<T>(page: Page, path: string, params?: Record<string, string>): Promise<T> {
  const response = await page.request.get(`${API_URL}/v1${path}`, { params });
  expect(response.ok(), `GET ${path} → ${response.status()}`).toBe(true);
  return (await response.json()) as T;
}

async function campaignPosts(page: Page): Promise<PostDto[]> {
  const { items } = await apiGet<PostListResponse>(page, "/posts", {
    campaignId: shared.campaignId!,
  });
  return [...items].sort((a, b) => a.ref.localeCompare(b.ref, "en", { numeric: true }));
}

async function postsByType(page: Page): Promise<{ carousel: PostDto; tiktok: PostDto }> {
  const posts = await campaignPosts(page);
  return {
    carousel: posts.find((post) => post.type === "CAROUSEL")!,
    tiktok: posts.find((post) => post.type === "TIKTOK")!,
  };
}

function variantOf(post: PostDto, platform: Platform): PostVariantDto {
  const variant = post.variants.find((candidate) => candidate.platform === platform);
  expect(variant, `${post.ref} has a ${platform} variant`).toBeTruthy();
  return variant!;
}

function nativeRatio(variant: PostVariantDto): number {
  const { width, height } = FORMAT_PIXELS[variant.format];
  return width / height;
}

/** "Instagram 4:5": the tab, the preview and the card's cut are named after it. */
function placeName(variant: PostVariantDto): string {
  return `${PLATFORM_LABEL[variant.platform]} ${VARIANT_FORMAT_ASPECT_RATIO[variant.format]}`;
}

/** Width and height from a JPEG's start-of-frame segment. */
function jpegSize(bytes: Buffer): [number, number] {
  expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
  let offset = 2;
  while (offset < bytes.length) {
    const marker = bytes[offset + 1]!;
    const length = bytes.readUInt16BE(offset + 2);
    // SOF0–SOF15, except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [bytes.readUInt16BE(offset + 7), bytes.readUInt16BE(offset + 5)];
    }
    offset += 2 + length;
  }
  throw new Error("No start-of-frame segment in the JPEG");
}

function loadedSize(image: Locator): Promise<[number, number] | null> {
  return image.evaluate((element) => {
    const img = element as HTMLImageElement;
    return img.complete && img.naturalWidth > 0 ? [img.naturalWidth, img.naturalHeight] : null;
  });
}

/** The on-screen box's width / height matches `ratio` within RATIO_TOLERANCE. */
async function expectRatio(locator: Locator, ratio: number): Promise<void> {
  await expect(locator).toBeVisible();
  await expect
    .poll(async () => {
      const box = await locator.boundingBox();
      return box && box.height > 0 ? Math.abs(box.width / box.height / ratio - 1) : Infinity;
    })
    .toBeLessThanOrEqual(RATIO_TOLERANCE);
}

function postCard(page: Page, ref: string): Locator {
  return page.getByRole("article", { name: `Post ${ref}`, exact: true });
}

async function openDrawer(page: Page, post: PostDto): Promise<Locator> {
  await postCard(page, post.ref)
    .getByRole("button", { name: `Open ${post.ref} details` })
    .click();
  const drawer = page.getByRole("dialog", { name: new RegExp(`^${post.ref}`) });
  await expect(drawer).toBeVisible();
  return drawer;
}

function variantTab(drawer: Locator, platform: Platform): Locator {
  return drawer
    .getByRole("tablist", { name: "Platform variants" })
    .getByRole("tab", { name: new RegExp(`^${PLATFORM_LABEL[platform]} `) });
}

async function openVariantTab(drawer: Locator, platform: Platform): Promise<Locator> {
  const tab = variantTab(drawer, platform);
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  const panel = drawer.getByRole("tabpanel");
  await expect(panel).toBeVisible();
  return panel;
}

test("one brief is cut for Instagram, Facebook and TikTok, each in its native format", async ({
  page,
}) => {
  test.setTimeout(PIPELINE_TIMEOUT + 90_000);
  await signIn(page, E2E_ADMIN);

  await primaryNav(page).getByRole("link", { name: "Clients" }).click();
  await page.waitForURL(/\/clients/);
  await page.getByRole("button", { name: "New client" }).click();
  const dialog = page.getByRole("dialog", { name: "New client" });
  await dialog.getByLabel("Name").fill(CLIENT);
  await dialog.getByText("More details").click();
  await dialog.getByLabel("Brand voice").fill("Warm, golden and unhurried, like the first bake.");
  await dialog.getByRole("button", { name: "Create client" }).click();
  await expect(toast(page, `${CLIENT} added`)).toBeVisible();
  // The new client's page opens.
  await expect(page).toHaveURL(/\/clients\/[^/?]+$/);
  const { items: clients } = await apiGet<ClientListResponse>(page, "/clients");
  shared.clientId = clients.find((candidate) => candidate.name === CLIENT)!.id;
  // This spec tests the Publisher's own scheduling: the time is scheduled at once.
  await scheduleAtOnce(page, shared.clientId);

  await primaryNav(page).getByRole("link", { name: "Brief", exact: true }).click();
  // It keeps the client whose page was open.
  await expect(page).toHaveURL(/\/brief\?client=[^&]+$/);
  const composer = await briefFor(page, CLIENT);
  await composer.fill(BRIEF);
  await composer.press("Enter");
  await expect(page).toHaveURL(/\/brief\/[^/]+$/);
  shared.campaignId = decodeURIComponent(new URL(page.url()).pathname.split("/").at(-1)!);

  const plan = page.getByRole("region", { name: "Plan v1" });
  await expect(plan).toContainText("Awaiting approval", { timeout: PIPELINE_TIMEOUT });
  await plan.getByRole("button", { name: "Start making it" }).click();
  await expect(toast(page, "Plan approved")).toBeVisible();
  await expect(page.getByText("Done: all 2 posts are ready for you.")).toBeVisible({
    timeout: PIPELINE_TIMEOUT,
  });

  const { carousel, tiktok } = await postsByType(page);
  expect(carousel.platforms).toEqual(["INSTAGRAM", "FACEBOOK", "TIKTOK"]);
  expect(tiktok.platforms).toEqual(["TIKTOK"]);
  const slides = carousel.copy!.slides!.length;
  const scenes = tiktok.copy!.script!.scenes.length;
  for (const post of [carousel, tiktok]) {
    expect(post.status).toBe("PENDING_APPROVAL");
    expect(post.variants.map((variant) => variant.platform)).toEqual(post.platforms);
    for (const variant of post.variants) {
      // Its platform's native format, every frame a READY JPEG of exactly that size.
      expect(variant.format).toBe(variantFormat(post.type, variant.platform));
      const { width, height } = FORMAT_PIXELS[variant.format];
      expect(variant.frames).toHaveLength(post === carousel ? slides : scenes);
      for (const frame of variant.frames) {
        expect(frame).toMatchObject({ status: "READY", width, height, mimeType: "image/jpeg" });
        const file = await page.request.get(frame.url!);
        expect(file.ok()).toBe(true);
        expect(file.headers()["content-type"]).toBe("image/jpeg");
        expect(jpegSize(await file.body())).toEqual([width, height]);
      }
    }
  }
  expect(variantOf(carousel, "INSTAGRAM").format).toBe("PORTRAIT_4_5");
  expect(variantOf(carousel, "FACEBOOK").format).toBe("SQUARE_1_1");
  // TikTok takes the carousel in photo mode, full-screen.
  expect(variantOf(carousel, "TIKTOK").format).toBe("VERTICAL_9_16");
  // The video goes out as its first clip (no ffmpeg), its overlays kept for the preview.
  const video = variantOf(tiktok, "TIKTOK");
  expect(video.format).toBe("VERTICAL_9_16");
  expect(video.video).toMatchObject({ assembler: "noop", overlaysBurned: false });

  // Each card shows its cuts at their native ratios.
  for (const post of [carousel, tiktok]) {
    const cuts = postCard(page, post.ref).getByRole("list", { name: "Platform cuts" });
    for (const variant of post.variants) {
      await expect(
        cuts.getByRole("button", { name: `Open the ${placeName(variant)} cut` }),
      ).toBeVisible();
    }
  }

  shared.state = await page.context().storageState();
});

test("the variant tabs preview each platform at its native ratio, and the carousel steps through every slide", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { context, page } = await openAs(browser);
  try {
    const { carousel, tiktok } = await postsByType(page);
    await page.goto(`/brief/${shared.campaignId!}`);

    // A cut on the card opens the drawer on its platform's tab.
    const facebook = variantOf(carousel, "FACEBOOK");
    await postCard(page, carousel.ref)
      .getByRole("button", { name: `Open the ${placeName(facebook)} cut` })
      .click();
    let drawer = page.getByRole("dialog", { name: new RegExp(`^${carousel.ref}`) });
    await expect(variantTab(drawer, "FACEBOOK")).toHaveAttribute("aria-selected", "true");
    await expect(
      drawer.getByRole("tablist", { name: "Platform variants" }).getByRole("tab"),
    ).toHaveCount(3);

    const count = carousel.copy!.slides!.length;
    for (const platform of ["INSTAGRAM", "FACEBOOK", "TIKTOK"] as const) {
      const variant = variantOf(carousel, platform);
      const name = placeName(variant);
      const panel = await openVariantTab(drawer, platform);
      const viewer = panel.getByRole("region", { name: `${name} carousel` });
      await expect(viewer).toHaveAttribute("aria-roledescription", "carousel");
      const position = viewer.getByText(/^\d+ \/ \d+$/);
      await expect(position).toHaveText(`1 / ${count}`);
      const slide = (n: number) => viewer.getByRole("group", { name: `${n} of ${count}` });
      const image = (n: number) =>
        slide(n).getByRole("img", { name: new RegExp(`^${name}, slide ${n} of ${count}`) });

      // The frame on screen has the platform's shape and its exact pixels.
      await expectRatio(image(1), nativeRatio(variant));
      const { width, height } = FORMAT_PIXELS[variant.format];
      await expect.poll(() => loadedSize(image(1)), { timeout: 15_000 }).toEqual([width, height]);
      await expect(slide(1)).toHaveAttribute("aria-roledescription", "slide");

      // Arrows through every slide, stopping at the end.
      const next = viewer.getByRole("button", { name: "Next slide" });
      const previous = viewer.getByRole("button", { name: "Previous slide" });
      await expect(previous).toHaveAttribute("aria-disabled", "true");
      for (let n = 2; n <= count; n += 1) {
        await next.click();
        await expect(position).toHaveText(`${n} / ${count}`);
        await expect(image(n)).toBeVisible();
        await expectRatio(image(n), nativeRatio(variant));
      }
      await expect(next).toHaveAttribute("aria-disabled", "true");
      // It stays focusable at the end (aria-disabled), and pressing it does nothing.
      await next.click({ force: true });
      await expect(position).toHaveText(`${count} / ${count}`);

      // The keyboard, on the focused viewport.
      await image(count).click();
      await page.keyboard.press("ArrowLeft");
      await expect(position).toHaveText(`${count - 1} / ${count}`);
      await page.keyboard.press("Home");
      await expect(position).toHaveText(`1 / ${count}`);
      await page.keyboard.press("End");
      await expect(position).toHaveText(`${count} / ${count}`);
      await page.keyboard.press("ArrowRight");
      await expect(position).toHaveText(`${count} / ${count}`);

      // The dots, then a swipe back and forth on touch.
      const dot = viewer.getByRole("button", { name: "Go to slide 2" });
      await dot.click();
      await expect(position).toHaveText(`2 / ${count}`);
      await expect(dot).toHaveAttribute("aria-current", "true");
      const viewport = viewer.locator(":scope > div").first();
      const stage = (await viewport.boundingBox())!;
      const swipe = async (from: number, to: number) => {
        const touch = { pointerType: "touch", pointerId: 7, isPrimary: true, bubbles: true };
        const clientY = stage.y + stage.height / 2;
        await viewport.dispatchEvent("pointerdown", { ...touch, clientX: stage.x + from, clientY });
        await viewport.dispatchEvent("pointerup", { ...touch, clientX: stage.x + to, clientY });
      };
      await swipe(stage.width * 0.8, stage.width * 0.2);
      await expect(position).toHaveText(`3 / ${count}`);
      await swipe(stage.width * 0.2, stage.width * 0.8);
      await expect(position).toHaveText(`2 / ${count}`);

      // What goes out there, counted against the platform's own limit.
      const caption = panel.getByRole("region", { name: `${PLATFORM_LABEL[platform]} caption` });
      await expect(caption).toContainText(variant.caption.split("\n")[0]!);
      await expect(caption).toContainText(platform === "FACEBOOK" ? "/ 63,206" : "/ 2,200");
      if (platform === "TIKTOK") {
        // Photo mode goes out under the same rules as a TikTok video.
        await expect(panel.getByRole("list", { name: "TikTok rules" })).toContainText("SELF_ONLY");
      }
      await expect(panel).toContainText(
        `${VARIANT_FORMAT_ASPECT_RATIO[variant.format]} · ${width}×${height} · ${count} slides`,
      );
    }
    await drawer.getByRole("button", { name: "Close" }).click();

    // The TikTok: 9:16, played live in Remotion's Player (the Designer's composition once the
    // variant has one, else the EnmoReel with every scene's overlay) while the noop assembler
    // sends its first clip, which the chip says. Here that clip is MockProvider's picture, so the
    // chip says the file is a stand-in picture and gives it no length.
    const video = variantOf(tiktok, "TIKTOK");
    drawer = await openDrawer(page, tiktok);
    const panel = await openVariantTab(drawer, "TIKTOK");
    const player = panel.getByRole("group", { name: "TikTok 9:16 video, motion preview" });
    await expectRatio(player, nativeRatio(video));
    await expect(panel.getByRole("img", { name: "TikTok 9:16 video, first clip" })).toHaveCount(0);
    expect(tiktok.placeholderVisuals).toBe(true);
    await expect(panel).toContainText("Preview. The file is a stand-in picture, not a video");
    await expect(panel).not.toContainText("The file is only the first");
    if (video.design) {
      // A designed reel types its words letter by letter, so the chip is what stands still.
      await expect(panel).toContainText("Designed");
      expect(video.design.spec.scenes).toHaveLength(video.frames.length);
    } else {
      const overlay = video.frames[0]!.overlay;
      if (overlay) await expect(player.getByText(overlay.text, { exact: true })).toBeVisible();
    }
    const rules = panel.getByRole("list", { name: "TikTok rules" });
    await expect(rules).toContainText("SELF_ONLY");
    await expect(rules).toContainText("AI-GENERATED");
    await expect(
      panel.getByRole("region", { name: "Scene frames" }).getByRole("listitem"),
    ).toHaveCount(video.frames.length);
    await expect(panel.getByRole("region", { name: "TikTok caption" })).toContainText("/ 2,200");
    await drawer.getByRole("button", { name: "Close" }).click();
  } finally {
    await context.close();
  }
});

test("Developer's Status tab: the System card names the visual provider, the video assembler and TikTok's audit", async ({
  browser,
}) => {
  const { context, page } = await openAs(browser);
  try {
    const capabilities = await apiGet<CapabilitiesResponse>(page, "/capabilities");
    expect(capabilities).toMatchObject({
      visual: { provider: "mock" },
      videoAssembly: "noop",
      tiktok: { audited: false },
      transcription: { provider: "mock" },
    });
    await page.goto("/developer?tab=status");
    const system = page.getByRole("region", { name: "System" });
    await expect(system).toBeVisible();
    for (const label of [
      "Test agents",
      "Placeholder images",
      "Dry run",
      "Sample transcripts",
      "First clip only",
      "TikTok private",
    ]) {
      await expect(system.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(system).toContainText("Test mode");

    // The top bar no longer carries the modes: it holds the primary navigation.
    const banner = page.getByRole("banner");
    await expect(banner.getByText("Test only", { exact: true })).toHaveCount(0);
    await expect(banner.getByRole("navigation", { name: "Primary" })).toBeVisible();

    // A phone still sees every mode on the card.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(system.getByText("TikTok private", { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("EnmoLab's Platform frames shelf shows the frames, grouped under the master each was cut from", async ({
  browser,
}) => {
  const { context, page } = await openAs(browser);
  try {
    const { carousel, tiktok } = await postsByType(page);
    const frames = await apiGet<AssetListResponse>(page, "/assets", {
      campaignId: shared.campaignId!,
      role: "VARIANT_FRAME",
    });
    const total = [carousel, tiktok].flatMap((post) => post.variants.flatMap((v) => v.frames));
    expect(frames.items.map((item) => item.id).sort()).toEqual(
      total.map((frame) => frame.assetId).sort(),
    );

    await page.goto(`/lab?campaignId=${encodeURIComponent(shared.campaignId!)}`);
    const takes = page.getByRole("list", { name: "Takes" });
    await expect(takes.getByRole("article").first()).toBeVisible();
    const shelf = page.getByRole("tablist", { name: "Shelves" }).getByRole("tab", {
      name: "Platform frames",
    });
    await expect(shelf).toHaveAttribute("aria-selected", "false");
    await shelf.click();
    await expect(shelf).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/[?&]role=VARIANT_FRAME(&|$)/);
    await expect(takes).toBeHidden();
    await expect(page.getByText(`${total.length} frames · current frames`)).toBeVisible();

    // Every frame sits in the group of the master it was cut from, named by where it goes.
    const masters = new Set<string>();
    for (const post of [carousel, tiktok]) {
      for (const variant of post.variants) {
        for (const frame of variant.frames) {
          const master = post.currentAssets.find((take) => take.id === frame.sourceAssetId)!;
          masters.add(master.id);
          const group = page.getByRole("region", {
            name: `Cut from ${post.ref} · ${master.shotId}`,
            exact: true,
          });
          const name = `${post.ref} · ${placeName(variant)} · frame ${frame.position + 1} · v1`;
          await expect(group.getByRole("article", { name, exact: true })).toBeVisible();
        }
      }
    }
    await expect(page.getByRole("region", { name: /^Cut from / })).toHaveCount(masters.size);
    await expect(page.getByRole("article")).toHaveCount(total.length);

    // A group opens its master take.
    const cut = variantOf(carousel, "INSTAGRAM").frames[0]!;
    const first = carousel.currentAssets.find((take) => take.id === cut.sourceAssetId)!;
    await page
      .getByRole("button", { name: `Open the master ${carousel.ref} · ${first.shotId}` })
      .click();
    await expect(page).toHaveURL(new RegExp(`[?&]asset=${first.id}$`));
    const drawer = page.getByRole("dialog", {
      name: new RegExp(`^${carousel.ref} · ${first.shotId} v${first.version}$`),
    });
    await expect(drawer).toContainText("Current take");
    await drawer.getByRole("button", { name: "Close" }).click();
  } finally {
    await context.close();
  }
});

test("approved, the posts publish in dry run to all three platforms and each tab links its live post", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { context, page } = await openAs(browser);
  try {
    await page.goto(`/brief/${shared.campaignId!}`);
    for (const post of await campaignPosts(page)) {
      const card = postCard(page, post.ref);
      await card.getByRole("button", { name: "Approve", exact: true }).click();
      await expect(toast(page, `${post.ref} approved`)).toBeVisible();
    }

    // The Publisher schedules each variant as a dry run: the carousel on all three platforms,
    // the TikTok on TikTok.
    await expect
      .poll(
        async () =>
          (await campaignPosts(page)).map((post) => [
            post.type,
            post.publishing.map((entry) => `${entry.platform}:${entry.status}:${entry.dryRun}`),
          ]),
        { timeout: 45_000 },
      )
      .toEqual([
        [
          "CAROUSEL",
          ["INSTAGRAM:SCHEDULED:true", "FACEBOOK:SCHEDULED:true", "TIKTOK:SCHEDULED:true"],
        ],
        ["TIKTOK", ["TIKTOK:SCHEDULED:true"]],
      ]);

    // The clock reaches the last slot: tick.publish queues every due job, the worker publishes.
    const last = (await campaignPosts(page))
      .flatMap((post) => post.publishing.map((entry) => entry.scheduledFor!))
      .sort()
      .at(-1)!;
    const tick = await page.request.post(`${API_URL}/v1/e2e/ticks/publish`, {
      data: { at: last },
      headers: { origin: WEB_URL },
    });
    expect(tick.ok(), `tick → ${tick.status()}`).toBe(true);
    expect(((await tick.json()) as { queued: number }).queued).toBeGreaterThanOrEqual(4);
    await expect
      .poll(async () => (await campaignPosts(page)).map((post) => post.status), {
        timeout: 45_000,
      })
      .toEqual(["LIVE", "LIVE"]);

    // The carousel has three live URLs, one per platform, each on that platform's tab with the
    // "Test only" tag; the TikTok has its own.
    const posts = await campaignPosts(page);
    const { carousel } = await postsByType(page);
    const urls = carousel.publishing.map((entry) => entry.liveUrl);
    expect(carousel.publishing.map((entry) => entry.platform)).toEqual([
      "INSTAGRAM",
      "FACEBOOK",
      "TIKTOK",
    ]);
    expect(new Set(urls).size).toBe(3);
    for (const post of posts) {
      const drawer = await openDrawer(page, post);
      for (const entry of post.publishing) {
        expect(entry).toMatchObject({ status: "PUBLISHED", dryRun: true });
        expect(entry.liveUrl).toMatch(DRY_RUN_URL);
        expect(entry.liveUrl).toContain(`/${entry.platform.toLowerCase()}/`);
        await expect(variantTab(drawer, entry.platform)).toHaveAccessibleName(
          /, not posted \(test\)$/,
        );
        const panel = await openVariantTab(drawer, entry.platform);
        const state = panel.getByRole("region", {
          name: `${PLATFORM_LABEL[entry.platform]} publishing`,
        });
        await expect(state).toContainText("Not posted (test)");
        await expect(state).toContainText("Test only");
        await expect(state.getByRole("link", { name: "View live post" })).toHaveCount(0);
      }
      await drawer.getByRole("button", { name: "Close" }).click();
    }
  } finally {
    await context.close();
  }
});

test("an admin connects TikTok, and a TikTok account shows SELF_ONLY and its tokens", async ({
  browser,
}) => {
  const { context, page } = await openAs(browser);
  try {
    const accountsPath = `/clients/${shared.clientId!}`;

    // This server has no TikTok app: the API refuses to start, and the button says why up front.
    const refused = await page.request.get(`${API_URL}/v1/oauth/tiktok/start`, {
      params: { clientId: shared.clientId! },
    });
    expect(refused.status()).toBe(503);
    expect(await refused.text()).toContain("TIKTOK_CLIENT_KEY");
    await page.goto(`${accountsPath}?tab=accounts`);
    const panel = page.getByRole("tabpanel", { name: "Accounts" });
    await expect(panel.getByRole("button", { name: "Connect Meta" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Connect TikTok" })).toBeDisabled();
    await expect(panel).toContainText("TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET");

    // With a TikTok app, /start answers with the consent URL and the browser goes there; TikTok
    // and the API's callback (covered by the API's own tests) are stood in for by sending the
    // browser straight to where the callback redirects once it has connected the creator.
    await page.route(/\/v1\/capabilities$/, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as CapabilitiesResponse;
      await route.fulfill({
        response,
        json: {
          ...body,
          tiktok: { ...body.tiktok, configured: true },
          integrations: { ...body.integrations, tiktok: true },
        },
      });
    });
    let started: string | null = null;
    await page.route(/\/v1\/oauth\/tiktok\/start\?/, (route) => {
      started = new URL(route.request().url()).searchParams.get("clientId");
      return route.fulfill({
        json: {
          authorizeUrl: `${WEB_URL}${accountsPath}?tab=accounts&oauth=tiktok&outcome=connected&connected=1`,
        },
      });
    });
    await page.reload();
    await panel.getByRole("button", { name: "Connect TikTok" }).click();
    await expect(toast(page, "1 TikTok account connected")).toBeVisible();
    expect(started).toBe(shared.clientId);
    await expect(page).toHaveURL(new RegExp(`${accountsPath}\\?tab=accounts$`));

    // A declined consent comes back as an error on the same tab.
    await page.goto(
      `${accountsPath}?tab=accounts&oauth=tiktok&outcome=error&message=${encodeURIComponent("The TikTok sign-in was cancelled.")}`,
    );
    await expect(toast(page, "Couldn't connect TikTok")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${accountsPath}\\?tab=accounts$`));

    // The account as the callback stores it: a day-long access token, a year-long refresh token.
    const now = Date.now();
    const refreshExpiresAt = new Date(now + 365 * 86_400_000).toISOString();
    const created = await page.request.post(
      `${API_URL}/v1/clients/${shared.clientId!}/social-accounts`,
      {
        headers: { origin: WEB_URL },
        data: {
          platform: "TIKTOK",
          externalId: "open-id-noor-bakery",
          handle: "noor.bakery",
          displayName: CLIENT,
          accessToken: "act.e2e-access-token",
          refreshToken: "rft.e2e-refresh-token",
          tokenExpiresAt: new Date(now + 24 * 3_600_000).toISOString(),
          refreshExpiresAt,
          scopes: [...TIKTOK_SCOPES],
          meta: { openId: "open-id-noor-bakery", username: "noor.bakery" },
        },
      },
    );
    expect(created.ok(), `connect → ${created.status()}`).toBe(true);
    await page.reload();
    const row = panel
      .getByRole("list", { name: "Connected accounts" })
      .getByRole("listitem")
      .filter({ hasText: "@noor.bakery" });
    await expect(row).toContainText("TikTok");
    await expect(row.getByText("SELF_ONLY", { exact: true })).toBeVisible();
    await expect(row).toContainText("refreshes daily");
    const refreshDate = new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(refreshExpiresAt));
    await expect(row).toContainText(`expires ${refreshDate}`);
    await expect(row).toContainText("goes out SELF_ONLY: visible to @noor.bakery alone");
  } finally {
    await context.close();
  }
});
