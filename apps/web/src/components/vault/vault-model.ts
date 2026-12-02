import { t, apart } from "@/i18n";
import {
  ASSET_SEARCH_MAX_LENGTH,
  AssetKind,
  COPY_LIMITS,
  VARIANT_FORMAT_ASPECT_RATIO,
  type Platform,
  type PostDto,
  type VariantFormat,
  type AssetDetailDto,
  type AssetDto,
  type AssetListQuery,
  type AssetOrigin,
  type NamedRef,
} from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { formatPixels } from "@/components/post/format";
import { CLIENT_PARAM, clientIdFromParams } from "@/lib/client-param";
import { isRendering } from "./media";

/*
 * The Vault's view model (DESIGN §E "vault", MASTER_PLAN §03): its filters as GET /assets reads
 * them, the Adapter's platform frames grouped under the master take each was cut from, the lineage
 * as the drawer draws it, and the optimistic take a Regenerate shows until the API answers. Pure,
 * so it is unit-tested.
 */

/* ── Filters ─────────────────────────────────────────────────────────────────────────────────── */

export interface VaultFilters {
  /** The search box as typed (the screen debounces it); matches prompt, campaign and shot id. */
  q: string;
  clientId: string | null;
  campaignId: string | null;
  /** One script scene, 0-based as the copy counts them (shown as "Scene 1"); null for any. */
  sceneIndex: number | null;
  /** One carousel slide, 0-based; null for any. Never set together with sceneIndex. */
  slideIndex: number | null;
  kind: AssetKind | null;
  /** Every version of every lineage, not only the current takes. */
  allVersions: boolean;
  /** The "Variants" chip: the Adapter's platform frames (role VARIANT_FRAME) instead of takes. */
  variants: boolean;
}

export const EMPTY_FILTERS: VaultFilters = {
  q: "",
  clientId: null,
  campaignId: null,
  sceneIndex: null,
  slideIndex: null,
  kind: null,
  allVersions: false,
  variants: false,
};

/** GET /assets filters without the cursor, which the infinite query pages with. */
export type AssetListFilters = Partial<Omit<AssetListQuery, "cursor" | "limit">>;

/** The query for the Vault's controls: a blank search and the "all" choices are left out. */
export function toAssetListFilters(filters: VaultFilters): AssetListFilters {
  const q = filters.q.trim().slice(0, ASSET_SEARCH_MAX_LENGTH);
  return {
    ...(q && { q }),
    ...(filters.clientId && { clientId: filters.clientId }),
    ...(filters.campaignId && { campaignId: filters.campaignId }),
    ...(filters.sceneIndex !== null && { sceneIndex: filters.sceneIndex }),
    ...(filters.sceneIndex === null &&
      filters.slideIndex !== null && { slideIndex: filters.slideIndex }),
    ...(filters.kind && { kind: filters.kind }),
    ...(filters.allVersions && { allVersions: true }),
    ...(filters.variants && { role: "VARIANT_FRAME" as const }),
  };
}

export function hasActiveFilters(filters: VaultFilters): boolean {
  return Object.keys(toAssetListFilters(filters)).length > 0;
}

/** The filters a Vault address carries (`/vault?campaignId=…&q=…`); anything unknown is dropped. */
export function filtersFromSearchParams(params: {
  get(name: string): string | null;
}): VaultFilters {
  const kind = AssetKind.safeParse(params.get("kind"));
  const sceneIndex = placeIndex(params.get("sceneIndex"), COPY_LIMITS.scenesMax);
  return {
    q: (params.get("q") ?? "").slice(0, ASSET_SEARCH_MAX_LENGTH),
    // `?client=` as everywhere else; the Lab's own older `?clientId=` still opens it.
    clientId: clientIdFromParams(params),
    campaignId: params.get("campaignId") || null,
    sceneIndex,
    // A take fills a scene or a slide, never both: a scene wins.
    slideIndex:
      sceneIndex === null ? placeIndex(params.get("slideIndex"), COPY_LIMITS.slidesMax) : null,
    kind: kind.success ? kind.data : null,
    allVersions: params.get("allVersions") === "true",
    variants: params.get("role") === "VARIANT_FRAME",
  };
}

/** A scene or slide index from the address: a whole number below `count`, else null. */
function placeIndex(value: string | null, count: number): number | null {
  if (value === null || !/^\d{1,3}$/.test(value)) return null;
  const index = Number(value);
  return index < count ? index : null;
}

/* ── Scene or slide ──────────────────────────────────────────────────────────────────────────── */

export interface PlaceOption {
  /** "" for any place, else "scene:<index>" or "slide:<index>". */
  value: string;
  label: string;
}

export const ANY_PLACE = "";

/**
 * The scene-or-slide filter's choices: every scene a script can have and every slide a carousel
 * can have (COPY_LIMITS), labelled 1-based as the post drawer and the take details label them.
 */
export const PLACE_OPTIONS: readonly PlaceOption[] = [
  { value: ANY_PLACE, label: t("Any scene or slide") },
  ...Array.from({ length: COPY_LIMITS.scenesMax }, (_, index) => ({
    value: `scene:${index}`,
    label: t("Scene {index}", { index: index + 1 }),
  })),
  ...Array.from({ length: COPY_LIMITS.slidesMax }, (_, index) => ({
    value: `slide:${index}`,
    label: t("Slide {index}", { index: index + 1 }),
  })),
];

/** The filters' place as a PLACE_OPTIONS value. */
export function placeOf(filters: Pick<VaultFilters, "sceneIndex" | "slideIndex">): string {
  if (filters.sceneIndex !== null) return `scene:${filters.sceneIndex}`;
  if (filters.slideIndex !== null) return `slide:${filters.slideIndex}`;
  return ANY_PLACE;
}

/** The filters narrowed to the place a PLACE_OPTIONS value names (any place for anything else). */
export function withPlace(filters: VaultFilters, value: string): VaultFilters {
  const match = /^(scene|slide):(\d+)$/.exec(value);
  const index = match ? Number(match[2]) : null;
  return {
    ...filters,
    sceneIndex: match?.[1] === "scene" ? index : null,
    slideIndex: match?.[1] === "slide" ? index : null,
  };
}

/**
 * The Vault's address for the applied filters and the open take (`?asset=`), so a view can be
 * shared or linked to (the post drawer links a shot straight to its take). Empty for the bare Vault.
 */
export function vaultSearch(filters: VaultFilters, assetId: string | null): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(toAssetListFilters(filters))) {
    // The client is `?client=` in every screen's address (lib/client-param.ts), not the API's name.
    params.set(key === "clientId" ? CLIENT_PARAM : key, String(value));
  }
  if (assetId) params.set("asset", assetId);
  const search = params.toString();
  return search ? `?${search}` : "";
}

/** Where the post drawer sends a shot: EnmoLab, with that take's drawer open. */
export function vaultTakeHref(assetId: string): string {
  return `/lab${vaultSearch(EMPTY_FILTERS, assetId)}`;
}

/* ── Platform frames ─────────────────────────────────────────────────────────────────────────── */

/** The Adapter's frames cut from one master take, in the order the list gave them. */
export interface FrameGroup {
  /** The master (Asset.parentAssetId); null for a frame that lost track of it. */
  masterId: string | null;
  frames: AssetDto[];
}

/** Frames grouped under their master, groups in order of their newest frame. */
export function groupFramesByMaster(frames: readonly AssetDto[]): FrameGroup[] {
  const groups = new Map<string | null, FrameGroup>();
  for (const frame of frames) {
    const masterId = frame.parentAssetId;
    const group = groups.get(masterId);
    if (group) group.frames.push(frame);
    else groups.set(masterId, { masterId, frames: [frame] });
  }
  return [...groups.values()];
}

/** Where a frame goes, when the post it belongs to is known (its variant's platform). */
export interface FramePlace {
  platform: Platform;
  format: VariantFormat;
}

/** Each variant of the posts, by id: frames name their variant, not their platform. */
export function variantPlaces(
  posts: readonly Pick<PostDto, "variants">[],
): Map<string, FramePlace> {
  const places = new Map<string, FramePlace>();
  for (const post of posts) {
    for (const variant of post.variants) {
      places.set(variant.id, { platform: variant.platform, format: variant.format });
    }
  }
  return places;
}

/** "p2 · Instagram 4:5 · frame 2"; the measured ratio stands in until the post is known. */
export function framePlaceLabel(
  frame: Pick<AssetDto, "post" | "position" | "aspectRatio">,
  place: FramePlace | null,
): string {
  const where = place
    ? `${PLATFORM_LABEL[place.platform]} ${VARIANT_FORMAT_ASPECT_RATIO[place.format]}`
    : frame.aspectRatio;
  return [
    frame.post?.ref,
    where,
    frame.position === null ? null : t("frame {position}", { position: frame.position + 1 }),
  ]
    .filter(Boolean)
    .map(apart)
    .join(" · ");
}

/** "p2 · Instagram 4:5 · frame 2 · v1": one version of one frame. */
export function frameLabel(
  frame: Pick<AssetDto, "post" | "position" | "version" | "aspectRatio">,
  place: FramePlace | null,
): string {
  return `${framePlaceLabel(frame, place)} · v${frame.version}`;
}

/* ── Labels ──────────────────────────────────────────────────────────────────────────────────── */

type Placed = Pick<AssetDto, "post" | "shotId">;

/** "p3 · s2": where the take sits; "Take" for one outside any post. */
export function shotLabel(asset: Placed): string {
  return [asset.post?.ref, asset.shotId].filter(Boolean).map(apart).join(" · ") || t("Take");
}

/** "p3 · s2 · v2": one version of one shot. */
export function takeLabel(asset: Placed & Pick<AssetDto, "version">): string {
  return `${shotLabel(asset)} · v${asset.version}`;
}

export const ORIGIN_LABEL: Readonly<Record<AssetOrigin, string>> = {
  direct: t("The Visual Director's shot list"),
  review: t("The Visual Director's review asked for another take"),
  vault: t("Regenerated in EnmoLab"),
  conversation: t("Asked for in a conversation"),
  design: t("Brought in from Design"),
};

/** Providers whose stored name isn't how a person writes it. */
const PROVIDER_NAME: Readonly<Record<string, string>> = {
  /** A version a teammate made in OpenDesign and brought in: real bytes, not a render. */
  opendesign: "OpenDesign",
};

/** "higgsfield · soul-v2", or the provider alone ("OpenDesign" for a version from Design). */
export function providerLabel(asset: Pick<AssetDto, "provider" | "providerModel">): string {
  const name = PROVIDER_NAME[asset.provider] ?? asset.provider;
  return asset.providerModel ? `${apart(name)} · ${apart(asset.providerModel)}` : name;
}

/** A version made in Design: where it came from in OpenDesign, and its exact fingerprint. */
export function designOriginOf(
  asset: Pick<AssetDto, "params">,
): NonNullable<AssetDto["params"]["design"]> | null {
  return asset.params.origin === "design" ? asset.params.design : null;
}

/** 7 → "7", 7.25 → "7.3". */
export function formatScore(score: number): string {
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

/** "1080×1350 · PNG · 412 KB"; only the parts that are known. */
export function fileLine(
  asset: Pick<AssetDto, "width" | "height" | "mimeType" | "bytes">,
): string | null {
  const parts = [
    asset.width && asset.height ? formatPixels(asset.width, asset.height) : null,
    asset.mimeType ? (asset.mimeType.split("/")[1] ?? asset.mimeType).toUpperCase() : null,
    asset.bytes === null ? null : formatBytes(asset.bytes),
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.map(apart).join(" · ") : null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return t("{size} B", { size: bytes });
  if (bytes < 1024 * 1024) return t("{size} KB", { size: Math.round(bytes / 1024) });
  return t("{size} MB", { size: (bytes / (1024 * 1024)).toFixed(1) });
}

/* ── Lineage ─────────────────────────────────────────────────────────────────────────────────── */

export interface LineageStep {
  take: AssetDto;
  /** The version posts use now. */
  current: boolean;
  /** Rejected by the review or failed to render: shown, but dimmed. */
  dimmed: boolean;
  /** The optimistic placeholder of a Regenerate the API hasn't answered yet. */
  pending: boolean;
}

/** v1 → v2 → v3, oldest first, as the drawer's timeline draws them. */
export function lineageSteps(detail: AssetDetailDto): LineageStep[] {
  return detail.lineage.versions.map((take) => ({
    take,
    current: take.id === detail.lineage.currentAssetId,
    dimmed: take.status === "REJECTED" || take.status === "FAILED",
    pending: isPendingTake(take.id),
  }));
}

/* ── Revision chat ───────────────────────────────────────────────────────────────────────────── */

/** One exchange in a take's revision chat: what was asked for, and what came of it. */
export interface RevisionTurn {
  id: string;
  version: number;
  /** Who asked: the teammate, the Visual Director's review, or a revision round. */
  who: string;
  request: string;
  /** The request is the teammate's own words (shown as their message, not a system line). */
  verbatim: boolean;
  reply: string;
  tone: "done" | "working" | "dropped";
  at: string;
  /** Who answers: the Visual Director renders; a version from Design was made by a person. */
  by: "visual-director" | "design";
}

/**
 * The lineage as a chat (UI revision R16): every version after v1 answers a request, a teammate's
 * instruction (verbatim), the review asking for another take, or a revision round re-planning the
 * shot. A version brought in from Design was no request to the Visual Director: it reads as the
 * teammate who brought it in, with the file it came from. Oldest first, like the timeline.
 */
export function revisionTurns(steps: readonly LineageStep[]): RevisionTurn[] {
  return steps.slice(1).map(({ take, current, pending }) => {
    const { origin, instruction } = take.params;
    const design = designOriginOf(take);
    const { version } = take;
    if (design || origin === "design") {
      return {
        id: take.id,
        version,
        who: take.createdBy?.name ?? t("The team"),
        request: design
          ? t("Brought v{version} in from Design: {path}", { version, path: design.path })
          : t("Brought v{version} in from Design", { version }),
        verbatim: false,
        reply: current
          ? t("v{version} is now the current version, exactly as it was made in Design.", {
              version,
            })
          : t("v{version} came in exactly as it was made in Design.", { version }),
        tone: "done",
        at: take.createdAt,
        by: "design",
      } satisfies RevisionTurn;
    }
    const who =
      take.createdBy?.name ??
      (origin === "review"
        ? t("Visual Director's review")
        : origin === "direct"
          ? t("Revision round")
          : t("The team"));
    const request =
      instruction ??
      (origin === "review"
        ? t("Asked for another take after reviewing the last one.")
        : origin === "direct"
          ? t("The plan changed, so the shot was planned again.")
          : t("Another take, no note."));
    const reply =
      pending || take.status === "QUEUED"
        ? t("v{version} is queued.", { version })
        : take.status === "RENDERING"
          ? t("Rendering v{version}…", { version })
          : take.status === "READY"
            ? current
              ? t("v{version} is ready and is now the current take.", { version })
              : t("v{version} is ready.", { version })
            : take.status === "REJECTED"
              ? t("v{version} didn't pass review, so the last good take stays.", { version })
              : t("v{version} failed to render.", { version });
    return {
      id: take.id,
      version,
      who,
      request,
      verbatim: instruction !== null,
      reply,
      tone:
        take.status === "READY"
          ? "done"
          : take.status === "REJECTED" || take.status === "FAILED"
            ? "dropped"
            : "working",
      at: take.createdAt,
      by: "visual-director",
    } satisfies RevisionTurn;
  });
}

/** The version the drawer shows: the one picked, else the one opened, else the current one. */
export function selectedTake(detail: AssetDetailDto, selectedId: string | null): AssetDto {
  const { versions } = detail.lineage;
  return (
    versions.find((take) => take.id === selectedId) ??
    versions.find((take) => take.id === detail.id) ??
    versions.find((take) => take.id === detail.lineage.currentAssetId) ??
    versions.at(-1) ??
    detail
  );
}

/** Whether a take of the lineage is still rendering (the API refuses a Regenerate meanwhile). */
export function lineageInFlight(detail: AssetDetailDto): boolean {
  return detail.lineage.versions.some((take) => isRendering(take.status));
}

/** Only the Visual Director's shots on a post can be regenerated: it needs their context back. */
export function canRegenerate(asset: Pick<AssetDto, "role" | "post" | "params">): boolean {
  return asset.role === "SHOT" && asset.post !== null && asset.params.shot !== null;
}

/** A Regenerate's instruction as the API gets it: the note verbatim, or null when it is blank. */
export function instructionOf(note: string): string | null {
  return note.trim().length > 0 ? note : null;
}

const PENDING_PREFIX = "pending:";

export function isPendingTake(id: string): boolean {
  return id.startsWith(PENDING_PREFIX);
}

/** The placeholder's id while the API decides on a Regenerate of `sourceId`. */
export function pendingTakeId(sourceId: string): string {
  return `${PENDING_PREFIX}${sourceId}`;
}

/**
 * The take a Regenerate will add, drawn at once (QUEUED, shimmering) and replaced by the API's
 * answer: the next version of the lineage, from `source`, carrying the instruction verbatim.
 */
export function pendingTake(
  source: AssetDto,
  detail: AssetDetailDto,
  {
    instruction,
    createdBy,
    now,
  }: { instruction: string | null; createdBy: NamedRef | null; now: string },
): AssetDto {
  const version = Math.max(...detail.lineage.versions.map((take) => take.version)) + 1;
  return {
    ...source,
    id: pendingTakeId(source.id),
    status: "QUEUED",
    version,
    isCurrent: false,
    parentAssetId: source.id,
    rootAssetId: detail.lineage.rootAssetId,
    params: { ...source.params, origin: "vault", instruction },
    url: null,
    posterUrl: null,
    mimeType: null,
    width: null,
    height: null,
    durationSec: null,
    bytes: null,
    review: null,
    regenCount: source.regenCount + 1,
    createdBy,
    createdAt: now,
    updatedAt: now,
  };
}

/** The detail with `take` added to (or replacing its id in) the lineage, kept in version order. */
export function withTake(detail: AssetDetailDto, take: AssetDto): AssetDetailDto {
  if (detail.lineage.rootAssetId !== take.rootAssetId) return detail;
  const versions = [...detail.lineage.versions.filter((existing) => existing.id !== take.id), take];
  versions.sort((a, b) => a.version - b.version || a.createdAt.localeCompare(b.createdAt));
  return { ...detail, lineage: { ...detail.lineage, versions } };
}

/** The detail without optimistic placeholders (the API answered, or refused). */
export function withoutPendingTakes(detail: AssetDetailDto): AssetDetailDto {
  const versions = detail.lineage.versions.filter((take) => !isPendingTake(take.id));
  if (versions.length === detail.lineage.versions.length) return detail;
  return { ...detail, lineage: { ...detail.lineage, versions } };
}
