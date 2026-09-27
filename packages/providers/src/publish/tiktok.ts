import type { z } from "zod";
import { TIKTOK_PATHS, tiktokConfigured, tiktokUrl, type TikTokConfig } from "../tiktok/config";
import { PublishError } from "./errors";
import { isLoopbackUrl } from "./public-url";
import { TIKTOK_DEFAULT_TIMEOUT_MS, TikTokClient, type TikTokRequest } from "./tiktok-client";
import { failedPostError, mayHaveTakenEffect, toPublishError } from "./tiktok-errors";
import {
  CreatorInfo,
  PUBLISH_ID,
  PostStatus,
  PublishInit,
  TIKTOK_INIT_MARKER,
  creatorIssues,
  photoInitBody,
  postKindOf,
  postSettings,
  privacyOffered,
  tiktokPayloadIssues,
  tiktokPostUrl,
  tiktokProfileUrl,
  videoInitBody,
  type TikTokPostKind,
  type TikTokPostSettings,
} from "./tiktok-post";
import type {
  DecryptedAccount,
  PublishOutcome,
  PublishPayload,
  PublishResume,
  Publisher,
} from "./types";
import { assertPublishable } from "./validate";

/*
 * TikTokPublisher (DESIGN §F "TikTok"), over the Content Posting API through an injected fetch:
 *   1. POST {baseUrl}/v2/post/publish/creator_info/query/ (privacy options, max video length)
 *   2. POST …/video/init/ with source PULL_FROM_URL, or …/content/init/ with media_type PHOTO for
 *      STATIC and CAROUSEL (photo mode); is_aigc set, SELF_ONLY until the app is audited
 *   3. POST …/status/fetch/ until PUBLISH_COMPLETE; publish_id is the job's containerId, so a
 *      retry resumes the status polling instead of initialising again
 * publish() answers `processing` as soon as the init returns its publish_id (handed to
 * resume.onContainer first); poll() takes it from there. The init is the one call that creates a
 * post, so TIKTOK_INIT_MARKER is recorded before it goes out and replaced by the publish_id (or
 * cleared when TikTok refuses it outright): a resume that finds the marker stops as UNCONFIRMED.
 * Every failure is a PublishError (tiktok-errors.ts); the post-building rules live in
 * tiktok-post.ts.
 */

export interface TikTokPublisherOptions extends TikTokConfig {
  fetch: typeof globalThis.fetch;
  /** Per-request timeout. */
  timeoutMs?: number;
}

type Published = Extract<PublishOutcome, { status: "published" }>;
type Processing = Extract<PublishOutcome, { status: "processing" }>;

/** A published TikTok post, and why its link opens the creator's profile when it does. */
export interface TikTokPublished extends Published {
  /**
   * Null when the link opens the post. Set when TikTok reported no public post id (a SELF_ONLY
   * post of an unaudited app, or one still in moderation): the link opens the creator's profile.
   */
  note: string | null;
}

export type TikTokPublishOutcome = TikTokPublished | Processing;

/** Where a post goes: the creator's token and, when stored, their username for the live URL. */
interface Target {
  token: string;
  username: string | null;
}

const INIT_PATH: Readonly<Record<TikTokPostKind, string>> = {
  video: TIKTOK_PATHS.videoInit,
  photo: TIKTOK_PATHS.contentInit,
};

function inboxError(publishId: string): PublishError {
  return new PublishError(
    "REJECTED",
    `TikTok put post ${publishId} in the creator's inbox instead of publishing it: nothing is live yet, and the creator finishes it in the TikTok app (or a retry posts it again)`,
    { retryable: false, containerSpent: true },
  );
}

function resumeRefused(containerId: string): PublishError {
  return new PublishError(
    "REJECTED",
    `Cannot resume "${containerId}": it isn't a TikTok publish_id. Cancel the job and approve the post again to start over.`,
  );
}

function initUnrecorded(): PublishError {
  return new PublishError(
    "UNCONFIRMED",
    "A TikTok init went out but its publish_id was never recorded (the worker stopped first), so TikTok may be posting it already: check the creator's TikTok profile, then retry to post it again or cancel the job",
  );
}

function withoutPublicLink(audited: boolean): string {
  return audited
    ? "TikTok hasn't made the post public yet (it may still be in moderation), so the link opens the creator's profile"
    : "Posted SELF_ONLY (only the creator can see it) until TikTok audits the app, so the link opens the creator's profile";
}

export class TikTokPublisher implements Publisher {
  readonly platform = "TIKTOK" as const;
  readonly mode = "live" as const;
  readonly options: TikTokPublisherOptions;
  readonly #client: TikTokClient;

  constructor(options: TikTokPublisherOptions) {
    this.options = options;
    this.#client = new TikTokClient({
      fetch: options.fetch,
      timeoutMs: options.timeoutMs ?? TIKTOK_DEFAULT_TIMEOUT_MS,
    });
  }

  async publish(
    payload: PublishPayload,
    account: DecryptedAccount | null,
    resume: PublishResume,
  ): Promise<TikTokPublishOutcome> {
    const valid = this.#validate(payload);
    const target = this.#target(account);
    // TikTok is making the post already: never initialise a second one.
    if (resume.containerId !== null) return this.#check(valid, target, resume.containerId);

    const creator = await this.#post(TIKTOK_PATHS.creatorInfo, target, {}, CreatorInfo);
    const settings = this.#settings(valid, creator);
    const kind = postKindOf(valid);
    // Nothing has gone out yet: if this can't be recorded, the error is simply retried.
    await resume.onContainer?.(TIKTOK_INIT_MARKER);
    const publishId = await this.#init(valid, target, kind, settings, resume);
    try {
      await resume.onContainer?.(publishId);
    } catch (error) {
      // A retry that can't find the publish_id would post a second copy.
      throw new PublishError(
        "UNCONFIRMED",
        `TikTok accepted the post (publish_id ${publishId}) but it couldn't be recorded: check the creator's TikTok profile before retrying`,
        { cause: error },
      );
    }
    return { status: "processing", containerId: publishId };
  }

  async poll(
    containerId: string,
    account: DecryptedAccount | null,
    payload: PublishPayload,
  ): Promise<TikTokPublishOutcome> {
    return this.#check(this.#validate(payload), this.#target(account), containerId);
  }

  /**
   * The checks every publisher runs, plus TikTok's own, before any HTTP. TikTok pulls the media
   * itself, so it must be public https, unless TikTok is on this machine (a contract fake).
   */
  #validate(payload: PublishPayload): PublishPayload {
    const valid = assertPublishable(payload, {
      requirePublicUrls: !isLoopbackUrl(this.options.baseUrl),
    });
    if (valid.platform !== "TIKTOK") {
      throw new PublishError(
        "INVALID_PAYLOAD",
        `A ${valid.platform} payload reached the TIKTOK publisher`,
        { issues: [{ path: "platform", message: "Expected TIKTOK" }] },
      );
    }
    const issues = tiktokPayloadIssues(valid);
    if (issues.length > 0) {
      const summary = issues.map((issue) => issue.message).join("; ");
      throw new PublishError("INVALID_PAYLOAD", `Not publishable: ${summary}`, { issues });
    }
    return valid;
  }

  #target(account: DecryptedAccount | null): Target {
    if (!tiktokConfigured(this.options)) {
      throw new PublishError(
        "NOT_CONFIGURED",
        "Live TikTok publishing needs TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET",
      );
    }
    if (!account) {
      throw new PublishError(
        "NOT_CONFIGURED",
        "Publishing to TikTok needs a connected TikTok account",
      );
    }
    if (account.platform !== "TIKTOK") {
      throw new PublishError(
        "NOT_CONFIGURED",
        `The TikTok publisher was handed a ${account.platform} account`,
      );
    }
    if (!account.accessToken) {
      throw new PublishError("AUTH", `The TikTok account ${account.handle} has no access token`);
    }
    return { token: account.accessToken, username: account.meta.username ?? null };
  }

  /** The post's privacy and interactions for this creator; refuses what TikTok would refuse. */
  #settings(payload: PublishPayload, creator: CreatorInfo): TikTokPostSettings {
    const issues = creatorIssues(payload, creator);
    if (issues.length > 0) {
      const summary = issues.map((issue) => issue.message).join("; ");
      throw new PublishError("INVALID_PAYLOAD", `Not publishable: ${summary}`, { issues });
    }
    const settings = postSettings(creator, this.options.audited);
    if (!privacyOffered(settings, creator)) {
      const offered = creator.privacy_level_options.join(", ") || "none";
      const why = this.options.audited
        ? ""
        : " (until TikTok audits the app, posts can only go out SELF_ONLY)";
      throw new PublishError(
        "REJECTED",
        `@${creator.creator_username}'s TikTok account doesn't offer ${settings.privacyLevel}${why}; it offers ${offered}`,
      );
    }
    return settings;
  }

  /**
   * video/init or content/init; an init that may have gone through is never repeated blindly. One
   * TikTok refused outright created nothing, so the marker recorded before it is cleared again.
   */
  async #init(
    payload: PublishPayload,
    target: Target,
    kind: TikTokPostKind,
    settings: TikTokPostSettings,
    resume: PublishResume,
  ): Promise<string> {
    const body =
      kind === "video" ? videoInitBody(payload, settings) : photoInitBody(payload, settings);
    try {
      const { publish_id: publishId } = await this.#client.envelope(
        this.#request(INIT_PATH[kind], target, body),
        PublishInit,
      );
      if (!PUBLISH_ID.test(publishId)) {
        throw new PublishError(
          "UNCONFIRMED",
          `TikTok answered the ${kind} init with an unusable publish_id; check the creator's TikTok profile before retrying`,
        );
      }
      return publishId;
    } catch (error) {
      const mapped = toPublishError(error);
      if (mapped.code === "UNCONFIRMED") throw mapped;
      if (mayHaveTakenEffect(mapped)) {
        throw new PublishError(
          "UNCONFIRMED",
          `The ${kind} init went out but its answer was lost (${mapped.message}), so TikTok may be posting it already: check the creator's TikTok profile, then retry to post it again or cancel the job`,
          { status: mapped.status, cause: error },
        );
      }
      try {
        await resume.onContainerCleared?.();
      } catch {
        // The marker stays, so a retry stops for a person to check: the cautious outcome.
      }
      throw mapped;
    }
  }

  /** One status/fetch: still processing, live, or a PublishError saying why not. */
  async #check(
    payload: PublishPayload,
    target: Target,
    publishId: string,
  ): Promise<TikTokPublishOutcome> {
    if (publishId === TIKTOK_INIT_MARKER) throw initUnrecorded();
    if (!PUBLISH_ID.test(publishId)) throw resumeRefused(publishId);
    const status = await this.#post(
      TIKTOK_PATHS.statusFetch,
      target,
      { publish_id: publishId },
      PostStatus,
    );
    switch (status.status) {
      case "PUBLISH_COMPLETE":
        return this.#published(payload, target, publishId, status);
      case "FAILED":
        throw failedPostError(publishId, status.fail_reason ?? null);
      case "SEND_TO_USER_INBOX":
        throw inboxError(publishId);
      default:
        // PROCESSING_DOWNLOAD, PROCESSING_UPLOAD, or a state TikTok added since: the service caps polls.
        return { status: "processing", containerId: publishId };
    }
  }

  async #published(
    payload: PublishPayload,
    target: Target,
    publishId: string,
    status: PostStatus,
  ): Promise<TikTokPublished> {
    const username = target.username ?? (await this.#username(target));
    const [postId] = status.publicaly_available_post_id ?? [];
    if (postId) {
      return {
        status: "published",
        externalId: postId,
        liveUrl: tiktokPostUrl(username, postKindOf(payload), postId),
        note: null,
      };
    }
    return {
      status: "published",
      externalId: publishId,
      liveUrl: tiktokProfileUrl(username),
      note: withoutPublicLink(this.options.audited),
    };
  }

  /** The creator's username when the account doesn't store it (a manually connected token). */
  async #username(target: Target): Promise<string> {
    const creator = await this.#post(TIKTOK_PATHS.creatorInfo, target, {}, CreatorInfo);
    return creator.creator_username;
  }

  #request(path: string, target: Target, json: Record<string, unknown>): TikTokRequest {
    return {
      method: "POST",
      url: tiktokUrl(this.options.baseUrl, path),
      token: target.token,
      json,
    };
  }

  async #post<T extends z.ZodType>(
    path: string,
    target: Target,
    json: Record<string, unknown>,
    schema: T,
  ): Promise<z.output<T>> {
    try {
      return await this.#client.envelope(this.#request(path, target, json), schema);
    } catch (error) {
      throw toPublishError(error);
    }
  }
}
