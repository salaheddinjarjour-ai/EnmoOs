import { PublishError, type PublishErrorCode } from "./errors";
import {
  TikTokApiError,
  TikTokResponseError,
  TikTokTransportError,
  isTikTokError,
} from "./tiktok-client";

/*
 * TikTok's failures as PublishErrors, so the publish service knows what to do next (errors.ts):
 * a token TikTok no longer honours (or one without the posting scope) is AUTH, and the account is
 * marked; rate limits and outages are retried; refusals a retry can't fix (the creator's daily
 * cap, a posting ban, an unverified media domain, a privacy level the creator doesn't offer) are
 * permanent, each with what a person does about it. Codes as TikTok documents them for the
 * Content Posting API (error.code, and status/fetch's fail_reason).
 */

interface Known {
  code: PublishErrorCode;
  /** What happened and what a person does about it. */
  message: string;
}

const KNOWN: Readonly<Record<string, Known>> = {
  access_token_invalid: {
    code: "AUTH",
    message: "TikTok no longer accepts the account's access token; reconnect the TikTok account",
  },
  scope_not_authorized: {
    code: "AUTH",
    message:
      "the account's token doesn't allow posting (video.publish); reconnect the TikTok account and allow it",
  },
  rate_limit_exceeded: {
    code: "RATE_LIMITED",
    message: "TikTok is rate-limiting the app; the post goes out on a later try",
  },
  reached_active_user_cap: {
    code: "RATE_LIMITED",
    message: "the app reached TikTok's daily cap on creators posting through it",
  },
  spam_risk_too_many_posts: {
    code: "REJECTED",
    message:
      "the creator reached TikTok's daily limit on posts published through apps; retry the post tomorrow",
  },
  spam_risk_user_banned_from_posting: {
    code: "REJECTED",
    message:
      "TikTok has blocked this account from posting; the creator has to resolve it in the TikTok app before anything can go out",
  },
  url_ownership_unverified: {
    code: "REJECTED",
    message:
      "TikTok only pulls media from domains verified for the app: verify the asset domain in the TikTok developer portal, then retry",
  },
  privacy_level_option_mismatch: {
    code: "REJECTED",
    message:
      "the privacy level the post was sent with isn't one the creator's account offers; retry to pick again",
  },
  unaudited_client_can_only_post_to_private_accounts: {
    code: "REJECTED",
    message:
      "until TikTok audits the app it can only post to private accounts: make the TikTok account private, or finish the app audit",
  },
  internal_error: {
    code: "UNAVAILABLE",
    message: "TikTok had an internal error",
  },
};

/** status/fetch's fail_reason for a post TikTok gave up on. */
const FAIL_REASONS: Readonly<Record<string, Known>> = {
  auth_removed: {
    code: "AUTH",
    message: "the creator removed the app's access while the post was processing; reconnect it",
  },
  spam_risk_too_many_posts: KNOWN.spam_risk_too_many_posts!,
  spam_risk_user_banned_from_posting: KNOWN.spam_risk_user_banned_from_posting!,
  spam_risk_text: {
    code: "REJECTED",
    message: "TikTok flagged the caption as spam; edit it and approve the post again",
  },
  spam_risk: { code: "REJECTED", message: "TikTok flagged the post as spam" },
  publish_cancelled: {
    code: "REJECTED",
    message: "the post was cancelled on TikTok before it went out",
  },
  video_pull_failed: {
    code: "MEDIA_FAILED",
    message: "TikTok couldn't download the video from its URL",
  },
  photo_pull_failed: {
    code: "MEDIA_FAILED",
    message: "TikTok couldn't download the photos from their URLs",
  },
  file_format_check_failed: {
    code: "MEDIA_FAILED",
    message: "TikTok doesn't take the file's format",
  },
  duration_check_failed: {
    code: "MEDIA_FAILED",
    message: "the video's length is outside what the creator may post",
  },
  frame_rate_check_failed: {
    code: "MEDIA_FAILED",
    message: "TikTok doesn't take the video's frame rate",
  },
  picture_size_check_failed: {
    code: "MEDIA_FAILED",
    message: "TikTok doesn't take the picture's size",
  },
  internal: { code: "MEDIA_FAILED", message: "TikTok failed to process the media internally" },
};

function apiErrorCode(error: TikTokApiError): PublishErrorCode {
  const known = KNOWN[error.code];
  if (known) return known.code;
  if (error.status === 401) return "AUTH";
  if (error.status === 429) return "RATE_LIMITED";
  if (error.status >= 500) return "UNAVAILABLE";
  return "REJECTED";
}

function transportErrorCode(error: TikTokTransportError): PublishErrorCode {
  const { status } = error;
  if (status === 429) return "RATE_LIMITED";
  if (status === 401) return "AUTH";
  if (status === null || status === 408 || status >= 500) return "UNAVAILABLE";
  return "REJECTED";
}

function withCode(message: string, code: string): string {
  return `${message} (TikTok: ${code})`;
}

/** Any error from a TikTok call as a PublishError; PublishErrors pass through unchanged. */
export function toPublishError(error: unknown): PublishError {
  if (error instanceof PublishError) return error;
  if (!isTikTokError(error)) {
    const message = error instanceof Error ? error.message : String(error);
    return new PublishError("UNAVAILABLE", `Publishing to TikTok failed: ${message}`, {
      cause: error,
    });
  }
  if (error instanceof TikTokApiError) {
    const known = KNOWN[error.code];
    const message = known
      ? withCode(known.message, error.code)
      : error.detail
        ? withCode(error.detail, error.code)
        : error.message;
    return new PublishError(apiErrorCode(error), message, { status: error.status, cause: error });
  }
  if (error instanceof TikTokTransportError) {
    return new PublishError(transportErrorCode(error), error.message, {
      status: error.status,
      cause: error,
    });
  }
  const unexpected: TikTokResponseError = error;
  return new PublishError("REJECTED", unexpected.message, { cause: unexpected });
}

/**
 * Whether the TikTok call that failed with `error` may have taken effect all the same: an outage
 * (a timeout, a dropped connection, a 5xx without TikTok's envelope) or a 2xx that couldn't be read.
 * TikTok's own error envelope says it created nothing.
 */
export function mayHaveTakenEffect(error: PublishError): boolean {
  const cause: unknown = error.cause;
  return cause instanceof TikTokResponseError || cause instanceof TikTokTransportError;
}

/**
 * status/fetch said FAILED: why, as a PublishError (never retried automatically). The publish_id
 * is spent: TikTok never answers anything else for it, so a retry has to initialise a new post.
 */
export function failedPostError(publishId: string, failReason: string | null): PublishError {
  const known = failReason ? FAIL_REASONS[failReason] : undefined;
  if (known) {
    return new PublishError(
      known.code,
      withCode(`TikTok gave up on post ${publishId}: ${known.message}`, failReason ?? "failed"),
      { retryable: false, containerSpent: true },
    );
  }
  const why = failReason ? ` (${failReason})` : "";
  return new PublishError("MEDIA_FAILED", `TikTok gave up on post ${publishId}${why}`, {
    retryable: false,
    containerSpent: true,
  });
}
