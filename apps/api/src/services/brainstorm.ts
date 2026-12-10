import type { Prisma } from "@enmo/db";
import {
  BrainstormEmbed,
  brainstormProviderOf,
  type BrainstormCommentDto,
  type BrainstormCommentListResponse,
  type BrainstormItemDto,
  type BrainstormListQuery,
  type BrainstormListResponse,
  type CreateBrainstormCommentRequest,
  type CreateBrainstormItemRequest,
  type UpdateBrainstormItemRequest,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { notFound, unprocessable } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { entityUpdated } from "../realtime/entity";
import type { ServiceUser } from "./actor";
import { resolveEmbed } from "./oembed";
import { activeClient } from "./results";
import { ANYONE, withinScope, type Viewer } from "./client-access";

/*
 * A client's Brainstorm notebook (Phase 2, unit C): links with a preview, notes, images and voice
 * notes the whole team adds to, comments on, pins and archives. An archived client's notebook is
 * never shown, even by id, and an item that belongs to another client than the one the screen
 * names is a 404, exactly like an unknown one. A link's preview is asked of its provider once,
 * when the link is saved (services/oembed.ts); a provider that doesn't answer costs the preview,
 * not the link.
 */

/** The most comments one item shows; a notebook card is not a chat room. */
const COMMENTS_MAX = 500;

const INCLUDE = {
  client: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  _count: { select: { comments: true } },
} satisfies Prisma.BrainstormItemInclude;

type ItemRow = Prisma.BrainstormItemGetPayload<{ include: typeof INCLUDE }>;

export function toBrainstormItemDto(row: ItemRow): BrainstormItemDto {
  return {
    id: row.id,
    client: row.client,
    kind: row.kind,
    title: row.title,
    text: row.text,
    url: row.url,
    provider: row.kind === "LINK" ? brainstormProviderOf(row.url) : null,
    embed: parseStored(BrainstormEmbed.nullable(), row.embed, `BrainstormItem ${row.id}.embed`),
    uploadId: row.uploadId,
    pinned: row.pinned,
    commentCount: row._count.comments,
    createdBy: row.createdBy,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function findItemRow(deps: Deps, id: string, clientId?: string): Promise<ItemRow> {
  const row = await deps.prisma.brainstormItem.findFirst({
    where: { id, ...(clientId ? { clientId } : {}), client: { archivedAt: null } },
    include: INCLUDE,
  });
  if (!row) throw notFound("Brainstorm item");
  return row;
}

/* ── Reading ── */

/**
 * Pinned first, then newest first. Without a client, every active client's notebook; archived
 * items only when asked for.
 */
export async function listBrainstorm(
  deps: Deps,
  query: BrainstormListQuery,
  viewer: Viewer = ANYONE,
): Promise<BrainstormListResponse> {
  if (query.clientId) await activeClient(deps, query.clientId);
  const rows = await deps.prisma.brainstormItem.findMany({
    where: withinScope(viewer, {
      ...(query.clientId ? { clientId: query.clientId } : {}),
      client: { archivedAt: null },
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.includeArchived ? {} : { archivedAt: null }),
    } satisfies Prisma.BrainstormItemWhereInput),
    include: INCLUDE,
    orderBy: [{ pinned: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map(toBrainstormItemDto),
    nextCursor: rows.length > query.limit && last ? last.id : null,
  };
}

/* ── Changing ── */

/** What the row stores for each kind of item; a voice note's recording is checked here. */
async function contentOf(
  deps: Deps,
  body: CreateBrainstormItemRequest,
): Promise<Pick<Prisma.BrainstormItemUncheckedCreateInput, "url" | "embed" | "uploadId">> {
  switch (body.kind) {
    case "NOTE":
      return {};
    case "IMAGE":
      return { url: body.url };
    case "LINK": {
      const embed = await resolveEmbed(deps, body.url);
      return { url: body.url, ...(embed ? { embed } : {}) };
    }
    case "VOICE": {
      const upload = await deps.prisma.upload.findFirst({
        where: {
          id: body.uploadId,
          clientId: body.clientId,
          kind: "VOICE_NOTE",
          archivedAt: null,
        },
        select: { id: true, status: true },
      });
      if (!upload) throw notFound("Voice note");
      if (upload.status !== "READY") {
        throw unprocessable("Wait until the recording has finished uploading.");
      }
      return { uploadId: upload.id };
    }
  }
}

export async function createBrainstormItem(
  deps: Deps,
  user: ServiceUser,
  body: CreateBrainstormItemRequest,
): Promise<BrainstormItemDto> {
  await activeClient(deps, body.clientId);
  const content = await contentOf(deps, body);
  const row = await deps.prisma.brainstormItem.create({
    data: {
      clientId: body.clientId,
      kind: body.kind,
      title: body.title,
      text: body.text,
      createdById: user.id,
      ...content,
    },
    include: INCLUDE,
  });
  await entityUpdated(deps, "brainstorm", row);
  return toBrainstormItemDto(row);
}

export async function updateBrainstormItem(
  deps: Deps,
  id: string,
  body: UpdateBrainstormItemRequest,
  clientId?: string,
): Promise<BrainstormItemDto> {
  const current = await findItemRow(deps, id, clientId);
  if (current.kind === "NOTE" && body.text === "") {
    throw unprocessable("A note needs some text.");
  }
  const row = await deps.prisma.brainstormItem.update({
    where: { id: current.id },
    data: {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.text !== undefined ? { text: body.text } : {}),
      ...(body.pinned !== undefined ? { pinned: body.pinned } : {}),
      ...(body.archived !== undefined
        ? { archivedAt: body.archived ? (current.archivedAt ?? deps.clock.now()) : null }
        : {}),
    },
    include: INCLUDE,
  });
  await entityUpdated(deps, "brainstorm", row);
  return toBrainstormItemDto(row);
}

/* ── Comments ── */

const COMMENT_INCLUDE = {
  user: { select: { id: true, name: true } },
} satisfies Prisma.BrainstormCommentInclude;

function toCommentDto(
  row: Prisma.BrainstormCommentGetPayload<{ include: typeof COMMENT_INCLUDE }>,
): BrainstormCommentDto {
  return {
    id: row.id,
    itemId: row.itemId,
    author: row.user,
    text: row.text,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Oldest first, as a conversation reads. */
export async function listBrainstormComments(
  deps: Deps,
  id: string,
  clientId?: string,
): Promise<BrainstormCommentListResponse> {
  const item = await findItemRow(deps, id, clientId);
  const rows = await deps.prisma.brainstormComment.findMany({
    where: { itemId: item.id },
    include: COMMENT_INCLUDE,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: COMMENTS_MAX,
  });
  return { items: rows.map(toCommentDto) };
}

export async function createBrainstormComment(
  deps: Deps,
  user: ServiceUser,
  id: string,
  body: CreateBrainstormCommentRequest,
  clientId?: string,
): Promise<BrainstormCommentDto> {
  const item = await findItemRow(deps, id, clientId);
  const row = await deps.prisma.brainstormComment.create({
    data: { itemId: item.id, userId: user.id, text: body.text },
    include: COMMENT_INCLUDE,
  });
  await entityUpdated(deps, "brainstorm", item);
  return toCommentDto(row);
}
