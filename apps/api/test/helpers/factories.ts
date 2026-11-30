import { Prisma, type Asset, type Client, type User } from "@enmo/db";
import { assetStorageKey } from "@enmo/providers";
import {
  AssetParams,
  CreateClientRequest,
  FORMAT_PIXELS,
  MASTER_ASPECT_RATIO,
  pixelSizeFor,
  ROLE_LABEL,
  slugify,
  VariantFrameParams,
  type AspectRatio,
  type AssetKind,
  type AssetReview,
  type AssetRole,
  type AssetStatus,
  type CreateClientInput,
  type FrameCrop,
  type FrameOverlay,
  type Role,
  type Shot,
  type VariantFormat,
} from "@enmo/shared";
import { hash } from "@node-rs/argon2";
import { testDb } from "./db";

/* Rows created straight through Prisma, bypassing the API, for arranging test state. */

export const DEFAULT_TEST_PASSWORD = "correct-horse-battery-staple";

let sequence = 0;
const nextId = () => ++sequence;

export interface CreateUserInput {
  role?: Role;
  password?: string;
  email?: string;
  name?: string;
  isActive?: boolean;
}

/** The stored user plus the plaintext password, so tests can log in as them. */
export type TestUser = User & { password: string };

export async function createUser(input: CreateUserInput = {}): Promise<TestUser> {
  const n = nextId();
  const role = input.role ?? "EDITOR";
  const password = input.password ?? DEFAULT_TEST_PASSWORD;
  const user = await testDb().user.create({
    data: {
      email: (input.email ?? `${role.toLowerCase()}-${n}@enmo.test`).trim().toLowerCase(),
      name: input.name ?? `Test ${ROLE_LABEL[role]} ${n}`,
      role,
      isActive: input.isActive ?? true,
      passwordHash: await hash(password),
    },
  });
  return { ...user, password };
}

export type CreateTestClientInput = Partial<CreateClientInput> & {
  archivedAt?: Date | null;
  /**
   * Off unless a test asks for it, unlike a real client (on by default, milestone 7): the tests
   * of the Publisher's own scheduling go from approval straight to a job, as they always did;
   * the publishing plan's tests turn it on.
   */
  scheduleApproval?: boolean;
};

/** Fills every field with the same defaults as POST /v1/clients; the slug gets a unique suffix. */
export async function createClient(input: CreateTestClientInput = {}): Promise<Client> {
  const n = nextId();
  const { archivedAt = null, scheduleApproval = false, ...request } = input;
  // guidedSetup is a request field; the row carries it as inSetup.
  const { guidedSetup, ...data } = CreateClientRequest.parse({
    name: `Test Client ${n}`,
    ...request,
  });
  return testDb().client.create({
    data: {
      ...data,
      inSetup: guidedSetup,
      slug: data.slug ?? `${slugify(data.name)}-${n}`,
      discovery: data.discovery ?? Prisma.DbNull,
      archivedAt,
      scheduleApproval,
    },
  });
}

/* ─── assets (Phase 3) ───────────────────────────────────────────────────────────────────────── */

/** Where READY fixture assets claim to live; nothing is written there. */
export const FIXTURE_ASSET_BASE_URL = "https://files.enmo.test";

export interface CreateAssetInput {
  client: Pick<Client, "id">;
  campaignId?: string | null;
  postId?: string | null;
  role?: AssetRole;
  kind?: AssetKind;
  /** Defaults to READY, with a PNG url, storage key and pixel size filled in. */
  status?: AssetStatus;
  shotId?: string;
  sceneIndex?: number | null;
  slideIndex?: number | null;
  aspectRatio?: AspectRatio;
  prompt?: string;
  /** Merged over the defaults (a Shot from the fields above, origin "direct"). */
  params?: Partial<AssetParams>;
  review?: AssetReview | null;
  version?: number;
  parentAssetId?: string | null;
  rootAssetId?: string | null;
  isCurrent?: boolean;
  regenCount?: number;
  createdById?: string | null;
  createdAt?: Date;
}

/**
 * A shot Asset written straight through Prisma, as the visual loop would have left it: by default
 * a READY 9:16 master mock PNG, v1 and current. Its storage key follows assetStorageKey, but no file is
 * written; tests that serve the file put one in deps.storage themselves.
 */
export async function createAsset(input: CreateAssetInput): Promise<Asset> {
  const n = nextId();
  const kind = input.kind ?? "IMAGE";
  const status = input.status ?? "READY";
  const aspectRatio = input.aspectRatio ?? MASTER_ASPECT_RATIO;
  const prompt = input.prompt ?? `Fixture shot ${n}: an iced latte at golden hour`;
  const shot: Shot = {
    shotId: input.shotId ?? "s1",
    sceneIndex: input.sceneIndex ?? null,
    slideIndex: input.slideIndex ?? null,
    kind,
    aspectRatio,
    durationSec: kind === "VIDEO" ? 4 : null,
    prompt,
    negativePrompt: "",
    cameraNote: "Static, eye level",
    seed: null,
    referenceIds: [],
  };
  // A loose object parses to an index-signature type Prisma's Json input doesn't accept.
  const params = AssetParams.parse({
    shot,
    origin: "direct",
    ...input.params,
  }) as Prisma.InputJsonObject;
  const db = testDb();
  const asset = await db.asset.create({
    data: {
      clientId: input.client.id,
      campaignId: input.campaignId ?? null,
      postId: input.postId ?? null,
      role: input.role ?? "SHOT",
      kind,
      status,
      provider: "mock",
      prompt,
      negativePrompt: null,
      params,
      shotId: shot.shotId,
      sceneIndex: shot.sceneIndex,
      version: input.version ?? 1,
      parentAssetId: input.parentAssetId ?? null,
      rootAssetId: input.rootAssetId ?? null,
      isCurrent: input.isCurrent ?? true,
      regenCount: input.regenCount ?? 0,
      review: input.review ?? undefined,
      createdById: input.createdById ?? null,
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    },
  });
  if (status !== "READY") return asset;

  const mimeType = "image/png";
  const storageKey = assetStorageKey({ clientId: input.client.id, assetId: asset.id, mimeType });
  const url = `${FIXTURE_ASSET_BASE_URL}/${storageKey}`;
  const size = pixelSizeFor(aspectRatio);
  return db.asset.update({
    where: { id: asset.id },
    data: {
      providerJobId: `mock-${asset.id}`,
      storageKey,
      url,
      posterUrl: kind === "VIDEO" ? url : null,
      mimeType,
      width: size.width,
      height: size.height,
      durationSec: shot.durationSec,
      bytes: 48_000,
    },
  });
}

/**
 * The next version of `previous`'s lineage (parent → previous, root → its v1). By default it
 * becomes current and `previous` stops being current, as an accepted regeneration leaves them.
 */
export async function createAssetVersion(
  previous: Asset,
  input: Partial<Omit<CreateAssetInput, "client">> = {},
): Promise<Asset> {
  const isCurrent = input.isCurrent ?? true;
  if (isCurrent) {
    await testDb().asset.update({ where: { id: previous.id }, data: { isCurrent: false } });
  }
  const params = AssetParams.parse(previous.params);
  return createAsset({
    client: { id: previous.clientId },
    campaignId: previous.campaignId,
    postId: previous.postId,
    role: previous.role,
    kind: previous.kind,
    shotId: previous.shotId ?? undefined,
    sceneIndex: previous.sceneIndex,
    slideIndex: params.shot?.slideIndex ?? null,
    aspectRatio: params.shot?.aspectRatio,
    version: previous.version + 1,
    parentAssetId: previous.id,
    rootAssetId: previous.rootAssetId ?? previous.id,
    regenCount: previous.regenCount + 1,
    ...input,
    params: { origin: "review", taskId: params.taskId, ...input.params },
    isCurrent,
  });
}

export interface CreateVariantFrameInput {
  /** The PostVariant the frame belongs to. */
  variant: { id: string; postId: string; format: VariantFormat };
  /** The master take it is cut from (its client, campaign and post are the frame's). */
  source: Pick<Asset, "id" | "clientId" | "campaignId" | "postId">;
  position: number;
  status?: AssetStatus;
  version?: number;
  isCurrent?: boolean;
  crop?: FrameCrop;
  overlay?: FrameOverlay | null;
  taskId?: string | null;
}

/**
 * One of the Adapter's frames as the storage contract has it (orchestrator/variant-frames.ts): a
 * VARIANT_FRAME Asset of the variant at `position`, cut from `source`, with VariantFrameParams; a
 * READY frame is a JPEG at the variant's native size (FORMAT_PIXELS).
 */
export async function createVariantFrame(input: CreateVariantFrameInput): Promise<Asset> {
  const n = nextId();
  const status = input.status ?? "READY";
  const params = VariantFrameParams.parse({
    sourceAssetId: input.source.id,
    crop: input.crop ?? { focusX: 0.5, focusY: 0.42, zoom: 1 },
    overlay: input.overlay === undefined ? null : input.overlay,
    taskId: input.taskId ?? null,
  }) as Prisma.InputJsonObject;
  const db = testDb();
  const frame = await db.asset.create({
    data: {
      clientId: input.source.clientId,
      campaignId: input.source.campaignId,
      postId: input.source.postId ?? input.variant.postId,
      variantId: input.variant.id,
      position: input.position,
      role: "VARIANT_FRAME",
      kind: "IMAGE",
      status,
      provider: "sharp",
      prompt: `Fixture frame ${n} of ${input.variant.format}`,
      params,
      parentAssetId: input.source.id,
      version: input.version ?? 1,
      isCurrent: input.isCurrent ?? true,
    },
  });
  if (status !== "READY") return frame;
  const mimeType = "image/jpeg";
  const storageKey = assetStorageKey({
    clientId: input.source.clientId,
    assetId: frame.id,
    mimeType,
  });
  const size = FORMAT_PIXELS[input.variant.format];
  return db.asset.update({
    where: { id: frame.id },
    data: {
      storageKey,
      url: `${FIXTURE_ASSET_BASE_URL}/${storageKey}`,
      mimeType,
      width: size.width,
      height: size.height,
      bytes: 32_000,
    },
  });
}
