import { z } from "zod";
import { BrainstormKind } from "../enums";
import { HttpsUrl } from "./client";
import { Id, IsoDateTime, NamedRef, listResponse } from "./common";

/*
 * A client's Brainstorm notebook (Phase 2, unit C): links with a preview, notes and images the
 * whole team saves, comments on, pins and turns into a brief. A link's preview is what its
 * provider's oEmbed endpoint answered (apps/api services/oembed.ts): four plain fields, never the
 * provider's HTML. A voice-note item points at a finished voice-note upload (unit B), which keeps
 * the recording and its transcript.
 */

export const BRAINSTORM_TITLE_MAX_LENGTH = 200;
export const BRAINSTORM_TEXT_MAX_LENGTH = 10_000;
export const BRAINSTORM_COMMENT_MAX_LENGTH = 2_000;
export const BRAINSTORM_URL_MAX_LENGTH = 2048;
export const BRAINSTORM_PAGE_DEFAULT = 60;
export const BRAINSTORM_PAGE_MAX = 100;

/** What a preview keeps of a provider's title and author name. */
export const BRAINSTORM_EMBED_TITLE_MAX_LENGTH = 300;
export const BRAINSTORM_EMBED_AUTHOR_MAX_LENGTH = 120;

/** The sites whose links get a preview. Any other link is saved as a plain link. */
export const BrainstormProvider = z.enum([
  "YOUTUBE",
  "VIMEO",
  "TIKTOK",
  "INSTAGRAM",
  "FACEBOOK",
  "THREADS",
]);
export type BrainstormProvider = z.infer<typeof BrainstormProvider>;

export const BRAINSTORM_PROVIDER_LABEL: Readonly<Record<BrainstormProvider, string>> = {
  YOUTUBE: "YouTube",
  VIMEO: "Vimeo",
  TIKTOK: "TikTok",
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
  THREADS: "Threads",
};

/** Hosts (and their subdomains) whose links get a preview. Matched on the parsed host only. */
const PROVIDER_HOSTS: Readonly<Record<BrainstormProvider, readonly string[]>> = {
  YOUTUBE: ["youtube.com", "youtu.be", "youtube-nocookie.com"],
  VIMEO: ["vimeo.com"],
  TIKTOK: ["tiktok.com"],
  INSTAGRAM: ["instagram.com", "instagr.am"],
  FACEBOOK: ["facebook.com", "fb.watch"],
  THREADS: ["threads.net", "threads.com"],
};

/**
 * The host of an http(s) link, lower-cased, or null for anything that isn't a plain
 * `scheme://host[:port]/…` address (an address with a user name, a backslash or odd characters in
 * its host is not one). Written without `URL` so the API and the web app read links the same way.
 */
export function brainstormLinkHost(url: string): string | null {
  const match = /^https?:\/\/([a-z0-9.-]+)(?::\d{1,5})?(?=[/?#]|$)/i.exec(url.trim());
  const host = match?.[1]?.toLowerCase() ?? null;
  return host && !host.startsWith(".") && !host.endsWith(".") ? host : null;
}

/** The provider a link belongs to, or null: any other link is saved as a plain link. */
export function brainstormProviderOf(url: string | null): BrainstormProvider | null {
  const host = url === null ? null : brainstormLinkHost(url);
  if (host === null) return null;
  for (const provider of BrainstormProvider.options) {
    if (PROVIDER_HOSTS[provider].some((base) => host === base || host.endsWith(`.${base}`))) {
      return provider;
    }
  }
  return null;
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/** The 11-character id of a YouTube watch, short, shorts, live or embed link; null otherwise. */
export function youtubeVideoId(url: string): string | null {
  if (brainstormProviderOf(url) !== "YOUTUBE") return null;
  const rest = url.trim().replace(/^https?:\/\/[^/?#]*/i, "");
  const [pathAndQuery = ""] = rest.split("#");
  const [path = "", query = ""] = pathAndQuery.split("?");
  const host = brainstormLinkHost(url) ?? "";
  const candidates: (string | undefined)[] =
    host === "youtu.be" || host.endsWith(".youtu.be")
      ? [path.split("/")[1]]
      : [
          /^\/(?:shorts|live|embed|v)\/([^/]+)/.exec(path)?.[1],
          path === "/watch"
            ? query
                .split("&")
                .find((pair) => pair.startsWith("v="))
                ?.slice(2)
            : undefined,
        ];
  return candidates.find((id) => id !== undefined && YOUTUBE_ID.test(id)) ?? null;
}

/** The player a YouTube item may show: youtube-nocookie.com, built from the parsed id alone. */
export function youtubeEmbedSrc(videoId: string): string {
  return `https://www.youtube-nocookie.com/embed/${videoId}`;
}

/**
 * BrainstormItem.embed as stored: what the provider's oEmbed endpoint said about the link. Meta's
 * endpoints (Instagram, Facebook, Threads) answer without a title, author or thumbnail, so all
 * three may be null on a preview that did arrive.
 */
export const BrainstormEmbed = z.object({
  provider: BrainstormProvider,
  title: z.string().max(BRAINSTORM_EMBED_TITLE_MAX_LENGTH).nullable(),
  authorName: z.string().max(BRAINSTORM_EMBED_AUTHOR_MAX_LENGTH).nullable(),
  /** https only; shown with <img>, never fetched by the server. */
  thumbnailUrl: HttpsUrl.nullable(),
});
export type BrainstormEmbed = z.infer<typeof BrainstormEmbed>;

export const BrainstormItemDto = z.object({
  id: Id,
  client: NamedRef,
  kind: BrainstormKind,
  /** The team's own title; "" when none was given (a link then shows its preview's title). */
  title: z.string(),
  /** A note's body, or what the team wrote about a link or an image; "" when nothing. */
  text: z.string(),
  /** The link (LINK) or the image's address (IMAGE); null on notes and voice notes. */
  url: z.string().nullable(),
  /** The site a LINK belongs to, read from its address, whether or not a preview arrived. */
  provider: BrainstormProvider.nullable(),
  /** A LINK's preview; null for any other link, and while the provider hasn't answered. */
  embed: BrainstormEmbed.nullable(),
  /** The recording behind a VOICE item. */
  uploadId: Id.nullable(),
  pinned: z.boolean(),
  commentCount: z.int().nonnegative(),
  createdBy: NamedRef.nullable(),
  archivedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type BrainstormItemDto = z.infer<typeof BrainstormItemDto>;

/**
 * GET /v1/brainstorm: pinned first, then newest first, keyset-paginated (`cursor` is the id of the
 * last item of the previous page). Without `clientId` it lists every active client's notebook.
 * Archived items only with `includeArchived=true`.
 */
export const BrainstormListQuery = z.object({
  clientId: Id.optional(),
  kind: BrainstormKind.optional(),
  includeArchived: z.stringbool().default(false),
  cursor: Id.optional(),
  limit: z.coerce.number().int().min(1).max(BRAINSTORM_PAGE_MAX).default(BRAINSTORM_PAGE_DEFAULT),
});
export type BrainstormListQuery = z.infer<typeof BrainstormListQuery>;

export const BrainstormListResponse = z.object({
  items: z.array(BrainstormItemDto),
  /** Pass as `cursor` for the next page; null on the last one. */
  nextCursor: Id.nullable(),
});
export type BrainstormListResponse = z.infer<typeof BrainstormListResponse>;

const ItemTitle = z.string().trim().max(BRAINSTORM_TITLE_MAX_LENGTH);
const ItemText = z.string().trim().max(BRAINSTORM_TEXT_MAX_LENGTH);

/**
 * A link as pasted: a full web address. The browser shows and opens it; the server never requests
 * it (a preview is asked of the provider's own endpoint).
 */
export const BrainstormLinkUrl = z
  .string()
  .trim()
  .max(BRAINSTORM_URL_MAX_LENGTH)
  .pipe(z.url({ protocol: /^https?$/, error: "Use a full link, starting with https://" }));

/** An image by address: https only, so the browser can show it on an https page. */
export const BrainstormImageUrl = z.string().trim().max(BRAINSTORM_URL_MAX_LENGTH).pipe(HttpsUrl);

/**
 * POST /v1/brainstorm → BrainstormItemDto. A link, a note, an image, or a voice note: the
 * recording is uploaded first (unit B's tus endpoint, kind VOICE_NOTE) and the item names it.
 */
export const CreateBrainstormItemRequest = z.discriminatedUnion("kind", [
  z.object({
    clientId: Id,
    kind: z.literal("LINK"),
    url: BrainstormLinkUrl,
    title: ItemTitle.default(""),
    text: ItemText.default(""),
  }),
  z.object({
    clientId: Id,
    kind: z.literal("NOTE"),
    title: ItemTitle.default(""),
    text: ItemText.min(1, "Write the note first"),
  }),
  z.object({
    clientId: Id,
    kind: z.literal("IMAGE"),
    url: BrainstormImageUrl,
    title: ItemTitle.default(""),
    text: ItemText.default(""),
  }),
  z.object({
    clientId: Id,
    kind: z.literal("VOICE"),
    /** A finished voice-note upload of the same client. */
    uploadId: Id,
    title: ItemTitle.default(""),
    text: ItemText.default(""),
  }),
]);
export type CreateBrainstormItemRequest = z.infer<typeof CreateBrainstormItemRequest>;
export type CreateBrainstormItemInput = z.input<typeof CreateBrainstormItemRequest>;

/**
 * ?clientId on the routes that name one item: the client the screen is showing. An item that
 * belongs to another client is a 404, exactly like an unknown one.
 */
export const BrainstormItemQuery = z.object({ clientId: Id.optional() });
export type BrainstormItemQuery = z.infer<typeof BrainstormItemQuery>;

/** PATCH /v1/brainstorm/:id → BrainstormItemDto. Any subset; a note's text can't be emptied. */
export const UpdateBrainstormItemRequest = z
  .object({
    title: ItemTitle,
    text: ItemText,
    pinned: z.boolean(),
    /** true puts the item away (hidden unless asked for); false brings it back. */
    archived: z.boolean(),
  })
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "Nothing to update",
  });
export type UpdateBrainstormItemRequest = z.infer<typeof UpdateBrainstormItemRequest>;

export const BrainstormCommentDto = z.object({
  id: Id,
  itemId: Id,
  author: NamedRef,
  text: z.string(),
  createdAt: IsoDateTime,
});
export type BrainstormCommentDto = z.infer<typeof BrainstormCommentDto>;

/** GET /v1/brainstorm/:id/comments: oldest first, as a conversation reads. */
export const BrainstormCommentListResponse = listResponse(BrainstormCommentDto);
export type BrainstormCommentListResponse = z.infer<typeof BrainstormCommentListResponse>;

/** POST /v1/brainstorm/:id/comments → BrainstormCommentDto */
export const CreateBrainstormCommentRequest = z.object({
  text: z.string().trim().min(1).max(BRAINSTORM_COMMENT_MAX_LENGTH),
});
export type CreateBrainstormCommentRequest = z.infer<typeof CreateBrainstormCommentRequest>;
