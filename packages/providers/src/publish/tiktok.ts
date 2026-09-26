import type { TikTokConfig } from "../tiktok/config";
import { PublishError } from "./errors";
import type {
  DecryptedAccount,
  PublishOutcome,
  PublishPayload,
  PublishResume,
  Publisher,
} from "./types";

/*
 * TikTokPublisher (DESIGN §F "TikTok"), over the Content Posting API through an injected fetch:
 *   1. POST {baseUrl}/v2/post/publish/creator_info/query/ (privacy options, max video length)
 *   2. POST …/video/init/ with source PULL_FROM_URL, or …/content/init/ with media_type PHOTO for
 *      STATIC and CAROUSEL (photo mode); is_aigc set, SELF_ONLY until the app is audited
 *   3. POST …/status/fetch/ until PUBLISH_COMPLETE; publish_id is the job's containerId, so a
 *      retry resumes the status polling instead of initialising again
 * Phase 5 U1 implements the calls; until then a live TikTok publish fails without calling out.
 */

export interface TikTokPublisherOptions extends TikTokConfig {
  fetch: typeof globalThis.fetch;
  /** Per-request timeout. */
  timeoutMs?: number;
}

function notImplemented(): PublishError {
  return new PublishError("REJECTED", "Live TikTok publishing is not implemented yet");
}

export class TikTokPublisher implements Publisher {
  readonly platform = "TIKTOK" as const;
  readonly mode = "live" as const;
  readonly options: TikTokPublisherOptions;

  constructor(options: TikTokPublisherOptions) {
    this.options = options;
  }

  publish(
    _payload: PublishPayload,
    _account: DecryptedAccount | null,
    _resume: PublishResume,
  ): Promise<PublishOutcome> {
    return Promise.reject(notImplemented());
  }

  poll(
    _containerId: string,
    _account: DecryptedAccount | null,
    _payload: PublishPayload,
  ): Promise<PublishOutcome> {
    return Promise.reject(notImplemented());
  }
}
