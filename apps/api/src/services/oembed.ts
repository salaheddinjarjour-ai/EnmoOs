import {
  BRAINSTORM_EMBED_AUTHOR_MAX_LENGTH,
  BRAINSTORM_EMBED_TITLE_MAX_LENGTH,
  HttpsUrl,
  brainstormProviderOf,
  type BrainstormEmbed,
  type BrainstormProvider,
} from "@enmo/shared";
import { z } from "zod";
import type { Config } from "../config";
import type { Deps } from "../deps";

/*
 * Link previews for Brainstorm (Phase 2, unit C). A saved link is data: the server never requests
 * it. For the sites in the allow-list (YouTube, Vimeo, TikTok, Instagram, Facebook, Threads) it
 * asks that site's own oEmbed endpoint, a fixed host per provider, with the link as a query
 * parameter, and keeps four plain fields of the answer: provider, title, author and thumbnail. The
 * provider's `html` is dropped here and never stored. Everything fails soft: any problem (a
 * timeout, a redirect, an error status, an answer that isn't JSON) is a null preview and the link
 * is still saved. All HTTP goes through deps.fetch, so tests aim it at a fake and read every URL
 * it was asked for.
 *
 * Meta's endpoints answer public posts without an access token (since 15 June 2026; checked live
 * on 2026-10-11 for instagram_oembed, oembed_post and oembed_video), so no credential is ever
 * sent. Their answer today holds only the embed `html`: no title, author or thumbnail. A Meta
 * link's preview is therefore its provider and nothing else, unless Meta adds those fields back.
 */

/** A slow provider must not hold up saving a link. */
export const OEMBED_TIMEOUT_MS = 4000;
const OEMBED_MAX_BYTES = 64 * 1024;

/** The hosts the server may ever request for a preview; nothing a user typed is among them. */
export const OEMBED_HOSTS = {
  YOUTUBE: "www.youtube.com",
  VIMEO: "vimeo.com",
  TIKTOK: "www.tiktok.com",
  INSTAGRAM: "graph.facebook.com",
  FACEBOOK: "graph.facebook.com",
  THREADS: "graph.threads.net",
} as const satisfies Record<BrainstormProvider, string>;

/** Threads' API has its own host and version; it is not part of the Graph API's numbering. */
const THREADS_API_VERSION = "v1.0";

type OembedDeps = Pick<Deps, "fetch" | "logger"> & {
  config: Pick<Config, "META_GRAPH_VERSION">;
};

/** Facebook's endpoint depends on what the link points at: a video, or any other post. */
function facebookEndpoint(link: string): string {
  return /\/(?:videos?|reels?|watch)\b|^https?:\/\/fb\.watch\//i.test(link)
    ? "oembed_video"
    : "oembed_post";
}

/**
 * The one request a link gets: a GET on its provider's fixed endpoint, or null when the link has
 * no provider. It carries the link and nothing secret.
 */
export function oembedRequestUrl(
  link: string,
  config: OembedDeps["config"],
): { provider: BrainstormProvider; url: string } | null {
  const provider = brainstormProviderOf(link);
  if (provider === null) return null;
  const target = link.trim();
  const host = OEMBED_HOSTS[provider];
  let endpoint: URL;
  switch (provider) {
    case "YOUTUBE":
      endpoint = new URL(`https://${host}/oembed`);
      endpoint.searchParams.set("format", "json");
      break;
    case "VIMEO":
      endpoint = new URL(`https://${host}/api/oembed.json`);
      break;
    case "TIKTOK":
      endpoint = new URL(`https://${host}/oembed`);
      break;
    case "THREADS":
      endpoint = new URL(`https://${host}/${THREADS_API_VERSION}/oembed`);
      break;
    case "INSTAGRAM":
    case "FACEBOOK": {
      const name = provider === "FACEBOOK" ? facebookEndpoint(target) : "instagram_oembed";
      endpoint = new URL(`https://${host}/${config.META_GRAPH_VERSION}/${name}`);
      endpoint.searchParams.set("omitscript", "true");
      break;
    }
  }
  endpoint.searchParams.set("url", target);
  return { provider, url: endpoint.toString() };
}

/** The answer as far as a preview uses it; everything else (notably `html`) is ignored. */
const Answer = z.object({
  title: z.unknown().optional(),
  author_name: z.unknown().optional(),
  thumbnail_url: z.unknown().optional(),
});

function shortText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text === "" ? null : Array.from(text).slice(0, max).join("");
}

/** The preview a parsed answer makes; null when the answer isn't an object. */
export function embedFromAnswer(
  provider: BrainstormProvider,
  answer: unknown,
): BrainstormEmbed | null {
  const parsed = Answer.safeParse(answer);
  if (!parsed.success) return null;
  const thumbnail = HttpsUrl.safeParse(shortText(parsed.data.thumbnail_url, 2048));
  return {
    provider,
    title: shortText(parsed.data.title, BRAINSTORM_EMBED_TITLE_MAX_LENGTH),
    authorName: shortText(parsed.data.author_name, BRAINSTORM_EMBED_AUTHOR_MAX_LENGTH),
    thumbnailUrl: thumbnail.success ? thumbnail.data : null,
  };
}

/** Reads a JSON body of at most OEMBED_MAX_BYTES; anything bigger or malformed is null. */
async function readJson(response: Response): Promise<unknown> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > OEMBED_MAX_BYTES) return null;
  const body = response.body as AsyncIterable<Uint8Array> | null;
  if (!body) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop early cancels the rest of the stream.
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > OEMBED_MAX_BYTES) return null;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * The preview of a link, or null: it has no provider, the provider can't be asked, or it didn't
 * answer well. Never throws.
 */
export async function resolveEmbed(
  deps: OembedDeps,
  link: string,
): Promise<BrainstormEmbed | null> {
  const request = oembedRequestUrl(link, deps.config);
  if (request === null) return null;
  const { provider } = request;
  try {
    const response = await deps.fetch(request.url, {
      method: "GET",
      headers: { accept: "application/json" },
      // A redirect would leave the provider's fixed host.
      redirect: "error",
      signal: AbortSignal.timeout(OEMBED_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      deps.logger.info({ provider, status: response.status }, "oembed: no preview");
      return null;
    }
    const answer = await readJson(response);
    return answer === null ? null : embedFromAnswer(provider, answer);
  } catch (error) {
    // Only the kind of failure is logged, not the link someone saved.
    deps.logger.info(
      { provider, reason: error instanceof Error ? error.name : "error" },
      "oembed: no preview",
    );
    return null;
  }
}
