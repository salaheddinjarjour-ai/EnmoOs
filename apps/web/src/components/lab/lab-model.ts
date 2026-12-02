import { t, tList, tMessage, apart } from "@/i18n";
import type { AssetDto, AssetKind, PostDto, PostType } from "@enmo/shared";
import type { VaultFilters } from "@/components/vault/vault-model";
import { onlyDryRun } from "@/components/post/publishing";

/*
 * EnmoLab's view model (UI revision R15–R18): the shelves a client's work is grouped on, how far
 * along a render probably is, and how files are named in a client's "Download all" zip. Pure, so it
 * is unit-tested.
 */

/* ── Shelves ─────────────────────────────────────────────────────────────────────────────────── */

/** What the Lab shows for a client: everything, one kind, or the Adapter's platform frames. */
export type LabShelf = "all" | "video" | "image" | "frames";

export const LAB_SHELVES: ReadonlyArray<{ id: LabShelf; label: string }> = [
  { id: "all", label: t("Everything") },
  { id: "video", label: t("Videos") },
  { id: "image", label: t("Images") },
  { id: "frames", label: t("Platform frames") },
];

export function shelfOf(filters: Pick<VaultFilters, "kind" | "variants">): LabShelf {
  if (filters.variants) return "frames";
  if (filters.kind === "VIDEO") return "video";
  if (filters.kind === "IMAGE") return "image";
  return "all";
}

export function withShelf(filters: VaultFilters, shelf: LabShelf): VaultFilters {
  return {
    ...filters,
    variants: shelf === "frames",
    kind: shelf === "video" ? "VIDEO" : shelf === "image" ? "IMAGE" : null,
  };
}

/**
 * Said over the Videos shelf when what it lists are pictures the test server drew in the place of
 * video shots: the shelf is named for what was planned, not for what these files are.
 */
export function videoShelfNote(
  shelf: LabShelf,
  takes: readonly Pick<AssetDto, "provider">[],
): string | null {
  if (shelf !== "video") return null;
  const standIns = takes.filter((take) => take.provider === "mock").length;
  if (standIns === 0) return null;
  return standIns === takes.length
    ? t(
        "The test server drew a picture in place of each video shot here: none of these is a video.",
      )
    : t(
        "{standIns} of these {count} are pictures the test server drew in place of a video shot, not videos.",
        { standIns, count: takes.length },
      );
}

/** Picking a client keeps the other filters, but a campaign only while it belongs to that client. */
export function withClient(
  filters: VaultFilters,
  clientId: string | null,
  campaignClientId: (campaignId: string) => string | null | undefined,
): VaultFilters {
  const keepCampaign =
    filters.campaignId !== null &&
    (clientId === null || campaignClientId(filters.campaignId) === clientId);
  return { ...filters, clientId, campaignId: keepCampaign ? filters.campaignId : null };
}

/* ── Render progress ─────────────────────────────────────────────────────────────────────────── */

/**
 * How long a take usually takes from queue to file, by kind: a Higgsfield still lands in under a
 * minute, a clip in about three. Only an estimate for the progress bar; the take's own status
 * (over realtime) is what moves it to ready.
 */
export const TYPICAL_RENDER_SEC: Readonly<Record<AssetKind, number>> = {
  IMAGE: 45,
  VIDEO: 180,
};

/** The bar never claims to be done: it stops here until the file lands. */
const MAX_FRACTION = 0.95;
/** A queued take shows a sliver, so the bar reads as started. */
const QUEUED_FRACTION = 0.04;

export interface RenderProgress {
  /** 0–1, for the bar. */
  fraction: number;
  /** "About 2 min left", "Less than a minute left", "Taking longer than usual". */
  label: string;
  /** "Usually ready in about 3 min". */
  usual: string;
  overdue: boolean;
}

export function usualRenderLabel(kind: AssetKind): string {
  const seconds = TYPICAL_RENDER_SEC[kind];
  return seconds < 60
    ? t("Usually ready in under a minute")
    : t("Usually ready in about {count} min", { count: Math.round(seconds / 60) });
}

export function renderProgress(
  take: Pick<AssetDto, "kind" | "status" | "createdAt">,
  now: number,
): RenderProgress {
  const typical = TYPICAL_RENDER_SEC[take.kind];
  const usual = usualRenderLabel(take.kind);
  if (take.status === "QUEUED") {
    return {
      fraction: QUEUED_FRACTION,
      label: t("Waiting for a render slot"),
      usual,
      overdue: false,
    };
  }
  const elapsed = Math.max(0, (now - new Date(take.createdAt).getTime()) / 1000);
  const remaining = typical - elapsed;
  const fraction = Math.min(MAX_FRACTION, Math.max(QUEUED_FRACTION, elapsed / typical));
  if (remaining <= 0) {
    return { fraction: MAX_FRACTION, label: t("Taking longer than usual"), usual, overdue: true };
  }
  return {
    fraction,
    label:
      remaining < 60
        ? t("Less than a minute left")
        : t("About {count} min left", { count: Math.ceil(remaining / 60) }),
    usual,
    overdue: false,
  };
}

/* ── Download names ──────────────────────────────────────────────────────────────────────────── */

const EXTENSION_BY_MIME: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

/** Characters no file system or zip tool takes kindly to in a name. */
const UNSAFE_IN_NAMES = new Set("\\/:*?\"<>|#%&{}$!'@+`=");

/** A file-system-safe slug: Latin letters and digits kept, Arabic and other scripts kept as is. */
export function fileSlug(text: string, fallback = "untitled"): string {
  const slug = Array.from(text.normalize("NFKC"), (char) =>
    char.charCodeAt(0) < 0x20 || UNSAFE_IN_NAMES.has(char) ? " " : char,
  )
    .join("")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .toLowerCase()
    .slice(0, 60);
  return slug || fallback;
}

/** The file's extension, from its MIME type, else from its URL, else by kind. */
export function extensionOf(
  take: Pick<AssetDto, "kind" | "mimeType" | "url">,
  mimeType: string | null = take.mimeType,
): string {
  const fromMime = mimeType ? EXTENSION_BY_MIME[mimeType.split(";")[0]!.trim()] : undefined;
  if (fromMime) return fromMime;
  const fromUrl = take.url?.split(/[?#]/)[0]?.match(/\.([a-z0-9]{2,4})$/i)?.[1];
  if (fromUrl) return fromUrl.toLowerCase();
  return take.kind === "VIDEO" ? "mp4" : "png";
}

type Named = Pick<
  AssetDto,
  | "kind"
  | "mimeType"
  | "url"
  | "role"
  | "campaign"
  | "post"
  | "shotId"
  | "version"
  | "position"
  | "aspectRatio"
>;

/**
 * Where a file sits in the client's zip, and its name when downloaded alone:
 * `ramadan-iced-line/p3-s2-v2.mp4`, platform frames under `…/frames/p3-frame-1-4x5.png`.
 */
export function downloadPath(take: Named, mimeType: string | null = take.mimeType): string {
  const folder = fileSlug(take.campaign?.name ?? "", "no-campaign");
  const post = take.post ? fileSlug(take.post.ref, "post") : "take";
  const ext = extensionOf(take, mimeType);
  if (take.role === "VARIANT_FRAME") {
    const ratio = take.aspectRatio ? `-${take.aspectRatio.replace(":", "x")}` : "";
    return `${folder}/frames/${post}-frame-${(take.position ?? 0) + 1}${ratio}.${ext}`;
  }
  const shot = take.shotId ? `-${fileSlug(take.shotId, "shot")}` : "";
  return `${folder}/${post}${shot}-v${take.version}.${ext}`;
}

/** The file name alone (the last segment of downloadPath). */
export function downloadName(take: Named, mimeType?: string | null): string {
  return downloadPath(take, mimeType).split("/").at(-1)!;
}

/** Makes every path unique, keeping the first and numbering the rest (`a.png`, `a-2.png`). */
export function uniquePaths(paths: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return paths.map((path) => {
    const count = (seen.get(path) ?? 0) + 1;
    seen.set(path, count);
    if (count === 1) return path;
    const dot = path.lastIndexOf(".");
    const unique =
      dot > path.lastIndexOf("/")
        ? `${path.slice(0, dot)}-${count}${path.slice(dot)}`
        : `${path}-${count}`;
    seen.set(unique, 1);
    return unique;
  });
}

/** `barada-pack-enmo-lab-2026-10-09.zip`, dated in the viewer's zone. */
export function zipFileName(clientName: string, now: Date): string {
  const day = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
  return `${fileSlug(clientName, "client")}-enmo-lab-${day}.zip`;
}

/* ── Zip budget ──────────────────────────────────────────────────────────────────────────────── */

/** About as much as a browser tab holds comfortably while it builds one zip in memory. */
export const ZIP_BUDGET_BYTES = 1_500_000_000;
/** What a file of unknown size is assumed to weigh when the zip is planned. */
const UNKNOWN_SIZE = 20_000_000;

/** The newest files that fit the budget go in the zip; the rest are left for their own drawer. */
export function planZip<T extends Pick<AssetDto, "bytes">>(
  files: readonly T[],
  budget: number = ZIP_BUDGET_BYTES,
): { take: T[]; leave: T[] } {
  const take: T[] = [];
  const leave: T[] = [];
  let total = 0;
  for (const file of files) {
    const size = file.bytes ?? UNKNOWN_SIZE;
    if (total + size <= budget) {
      take.push(file);
      total += size;
    } else {
      leave.push(file);
    }
  }
  return { take, leave };
}

/** "p3-s2-v2.mp4, p1-s1-v1.png and 3 more", for a message about files left out. */
export function namesLine(takes: readonly Named[], shown = 2): string {
  const names = takes.slice(0, shown).map((take) => downloadName(take));
  const rest = takes.length - names.length;
  return tList(rest > 0 ? [...names, t("{count} more##files", { count: rest })] : names);
}

/* ── Tabs ───────────────────────────────────────────────────────────────────────────────────── */

/**
 * The Lab's sections: the deliverables (one per post, docs/LAB_STUDIO_PLAN.md), the shots (the
 * takes), the raw footage and voice notes, and what is rendering now.
 */
export type LabTab = "deliverables" | "assets" | "footage" | "rendering";

export const LAB_TABS: ReadonlyArray<{ id: LabTab; label: string }> = [
  { id: "deliverables", label: t("Deliverables") },
  { id: "assets", label: t("Shots") },
  { id: "footage", label: t("Footage") },
  { id: "rendering", label: t("Rendering now") },
];

/** The address parameters that only make sense on Shots: a take's filters, or an open take. */
const SHOT_PARAMS = [
  "asset",
  "q",
  "campaignId",
  "sceneIndex",
  "slideIndex",
  "kind",
  "allVersions",
  "role",
] as const;

/**
 * The tab an address lands on when it names none: Shots when it carries a shot filter or an open
 * take (links made before Deliverables existed, the post drawer's "open in EnmoLab"), else
 * Deliverables.
 */
export function impliedTab(search: string): LabTab {
  const params = new URLSearchParams(search);
  return SHOT_PARAMS.some((name) => params.has(name)) ? "assets" : "deliverables";
}

/** The tab the address names (`?tab=`), else the one its other parameters imply. */
export function tabOf(value: string | null, search = ""): LabTab {
  return LAB_TABS.find((tab) => tab.id === value)?.id ?? impliedTab(search);
}

/**
 * A search string ("" or "?a=b") with the tab added; the tab the address implies anyway stays out
 * of it, so a link to a take or a filter keeps its shape.
 */
export function withTab(search: string, tab: LabTab): string {
  const params = new URLSearchParams(search);
  params.delete("tab");
  const bare = params.toString() ? `?${params.toString()}` : "";
  if (tab === impliedTab(bare)) return bare;
  params.set("tab", tab);
  return `?${params.toString()}`;
}

/** Rendering now is only worth a tab while something renders, or while it is the open one. */
export function visibleTabs(active: LabTab, rendering: number): typeof LAB_TABS {
  return LAB_TABS.filter(
    (tab) => tab.id !== "rendering" || rendering > 0 || active === "rendering",
  );
}

/** A tile's one line: its shot, then the campaign (or client) unless one is already picked. */
export function tileLine(
  heading: string,
  campaignName: string | null,
  hideCampaign: boolean,
): string {
  return hideCampaign || !campaignName ? heading : `${apart(heading)} · ${apart(campaignName)}`;
}

/* ── Show more ──────────────────────────────────────────────────────────────────────────────── */

/** How many cards the grid adds each time: a screenful (two rows of eight), not an endless page. */
export const LAB_PAGE_STEP = 16;

/**
 * What "Show more" does: show another step of what is already loaded, and fetch the next page from
 * the API only when that step would run past what is loaded.
 */
export function nextShown(
  shown: number,
  loaded: number,
  hasNextPage: boolean,
): { shown: number; fetch: boolean } {
  const next = shown + LAB_PAGE_STEP;
  return { shown: next, fetch: next > loaded && hasNextPage };
}

/* ── Deliverables ───────────────────────────────────────────────────────────────────────────── */

/** Where a deliverable opens: the Studio (docs/LAB_STUDIO_PLAN.md). */
export function studioHref(postId: string): string {
  return `/lab/studio/${encodeURIComponent(postId)}`;
}

/** What a deliverable is called on its card, by post type. */
export const DELIVERABLE_KIND: Readonly<Record<PostType, string>> = {
  REEL: t("Video"),
  TIKTOK: t("TikTok video"),
  CAROUSEL: t("Carousel"),
  STATIC: t("Post"),
  STORY: t("Story"),
};

/**
 * A card's name: what the piece says, since "p1" repeats across a client's campaigns. Its kind
 * is said on the card already, so it is named only when there is nothing else to say.
 */
export function deliverableTitle(post: Pick<PostDto, "hook" | "ref">, kind: string): string {
  const hook = post.hook?.trim();
  return hook ? hook : `${apart(post.ref)} · ${kind}`;
}

export type DeliverableShelf = "all" | "video" | "carousel" | "static" | "story";

export const DELIVERABLE_SHELVES: ReadonlyArray<{ id: DeliverableShelf; label: string }> = [
  { id: "all", label: t("Everything") },
  { id: "video", label: t("Videos") },
  { id: "carousel", label: t("Carousels") },
  { id: "static", label: t("Posts") },
  { id: "story", label: t("Stories") },
];

export function deliverableShelfOf(type: PostType): Exclude<DeliverableShelf, "all"> {
  switch (type) {
    case "REEL":
    case "TIKTOK":
      return "video";
    case "CAROUSEL":
      return "carousel";
    case "STATIC":
      return "static";
    case "STORY":
      return "story";
  }
}

export type DeliverableTone = "working" | "ready" | "done" | "warning";

export interface DeliverableStatus {
  label: string;
  tone: DeliverableTone;
}

type StatusPost = Pick<PostDto, "status" | "failed" | "needsAttention" | "currentApproval"> &
  Partial<Pick<PostDto, "publishing" | "placeholderVisuals">>;

/**
 * Where a deliverable stands, in plain words, for its card and the Studio's header. A post whose
 * visuals are the test server's stand-ins says so where it would otherwise read as finished:
 * ready to review, approved or scheduled.
 */
export function deliverableStatus(post: StatusPost): DeliverableStatus {
  if (post.failed || post.needsAttention) return { label: t("Needs attention"), tone: "warning" };
  const standIn = post.placeholderVisuals === true;
  switch (post.status) {
    case "IDEA":
    case "DRAFTING":
      return { label: t("Drafting"), tone: "working" };
    case "VISUALIZING":
      return { label: t("Rendering"), tone: "working" };
    case "ADAPTING":
      return { label: t("Cutting for each platform"), tone: "working" };
    case "QA":
      return { label: t("Being checked"), tone: "working" };
    case "CHANGES_REQUESTED":
      return { label: t("Revising"), tone: "working" };
    case "PENDING_APPROVAL": {
      const round = post.currentApproval;
      if (round?.status === "PENDING" && !round.canDecide) {
        return {
          label: round.stepName
            ? t("Waiting for {stepName}", { stepName: tMessage(round.stepName) })
            : t("Waiting for approval"),
          tone: "ready",
        };
      }
      return {
        label: standIn ? t("Test stand-ins, ready to review") : t("Ready for your review"),
        tone: "ready",
      };
    }
    case "APPROVED":
      return { label: standIn ? t("Approved (test stand-ins)") : t("Approved"), tone: "done" };
    case "SCHEDULED":
      return { label: standIn ? t("Scheduled (test stand-ins)") : t("Scheduled"), tone: "done" };
    case "PUBLISHING":
      return { label: t("Going out"), tone: "working" };
    case "LIVE":
    case "SCORED":
      if (onlyDryRun(post.publishing ?? []))
        return { label: t("Not posted (test)"), tone: "ready" };
      return post.status === "LIVE"
        ? { label: t("Live"), tone: "done" }
        : { label: t("Results in"), tone: "done" };
    case "FAILED":
      return { label: t("Needs attention"), tone: "warning" };
  }
}

/** Newest first by last change, then by ref, so cards keep a stable order between refreshes. */
export function sortDeliverables<T extends Pick<PostDto, "updatedAt" | "ref">>(
  posts: readonly T[],
): T[] {
  return [...posts].sort((a, b) =>
    a.updatedAt === b.updatedAt
      ? a.ref.localeCompare(b.ref, undefined, { numeric: true })
      : a.updatedAt < b.updatedAt
        ? 1
        : -1,
  );
}

/** The deliverables of one shelf, and only those waiting on the viewer when asked. */
export function filterDeliverables<T extends Pick<PostDto, "type">>(
  posts: readonly T[],
  shelf: DeliverableShelf,
  waitingOnMe: boolean,
  decidable: (post: T) => boolean,
): T[] {
  return posts.filter(
    (post) =>
      (shelf === "all" || deliverableShelfOf(post.type) === shelf) &&
      (!waitingOnMe || decidable(post)),
  );
}
