import { z } from "zod";
import type { ClientConnectionField } from "./dto/client-connections";

/*
 * Every outside service ENMO OS uses or has a place for, once (Phase 2, unit J). The Integrations
 * screen and GET /v1/integrations are built from this list, so when a key or an account arrives
 * there is already one obvious place for it.
 *
 * `live` means an adapter exists and calls the service; `reserved` means the place is ready and
 * nothing calls it yet. What a service asks for changes over time, so `needs` is a checklist to
 * start from, not a promise: the owners check the provider's current terms before applying.
 */

export const INTEGRATION_GROUPS = [
  "Publishing",
  "Ads",
  "Messaging",
  "Creative",
  "Files",
  "AI and media",
] as const;
export const IntegrationGroup = z.enum(INTEGRATION_GROUPS);
export type IntegrationGroup = z.infer<typeof IntegrationGroup>;

export const IntegrationStage = z.enum(["live", "reserved"]);
export type IntegrationStage = z.infer<typeof IntegrationStage>;

export const IntegrationStatus = z.enum(["connected", "partial", "not_set"]);
export type IntegrationStatus = z.infer<typeof IntegrationStatus>;

export interface IntegrationDefinition {
  /** Stable, lowercase, hyphenated. */
  id: string;
  name: string;
  group: IntegrationGroup;
  /** One plain sentence. */
  usedFor: string;
  /** The ENMO OS screens it feeds (or will feed). */
  showsUpIn: readonly string[];
  stage: IntegrationStage;
  /** Workspace-level settings the service needs, all of them; names of server environment keys. */
  envKeys: readonly string[];
  /** Settings it can also use but does not need (an alternative way in). */
  optionalEnvKeys?: readonly string[];
  /** Per-client, non-secret ids kept on the client's Connections tab. */
  clientFields: readonly ClientConnectionField[];
  /** What the owners must obtain: an app, a review, a verification, a plan. */
  needs: readonly string[];
  /** The provider's official documentation. */
  docsUrl: string;
  /** The catch, when there is one. */
  note?: string;
}

const META_APP_KEYS = ["META_APP_ID", "META_APP_SECRET"] as const;

export const INTEGRATIONS: readonly IntegrationDefinition[] = [
  // ── Publishing ──
  {
    id: "instagram",
    name: "Instagram (Meta Graph API)",
    group: "Publishing",
    usedFor:
      "Publishes posts, reels and stories to a client's Instagram account and reads how they did.",
    showsUpIn: ["Calendar", "Approvals", "Results", "Clients (Accounts tab)"],
    stage: "live",
    envKeys: META_APP_KEYS,
    clientFields: [],
    needs: [
      "The Meta app (App ID and App Secret) with Instagram and Pages added",
      "Permissions: instagram_basic, instagram_content_publish, instagram_manage_insights, pages_show_list, pages_read_engagement, business_management",
      "Meta Business Verification and App Review (advanced access), so the app works on client accounts",
    ],
    docsUrl: "https://developers.facebook.com/docs/instagram-platform",
  },
  {
    id: "facebook-pages",
    name: "Facebook Pages (Meta Graph API)",
    group: "Publishing",
    usedFor: "Publishes posts to a client's Facebook Page and reads how they did.",
    showsUpIn: ["Calendar", "Approvals", "Results", "Clients (Accounts tab)"],
    stage: "live",
    envKeys: META_APP_KEYS,
    clientFields: [],
    needs: [
      "The same Meta app as Instagram",
      "Permissions: pages_manage_posts, pages_read_engagement, read_insights",
      "App Review for these permissions (check Meta's current terms before applying)",
    ],
    docsUrl: "https://developers.facebook.com/docs/pages-api",
  },
  {
    id: "meta-business-suite",
    name: "Meta Business Suite",
    group: "Publishing",
    usedFor:
      "Holds the agency's Meta business id and a system-user token for business-level Graph API calls.",
    showsUpIn: ["Clients", "Calendar"],
    stage: "reserved",
    envKeys: ["META_BUSINESS_ID", "META_SYSTEM_USER_TOKEN"],
    clientFields: [],
    needs: ["The agency's Meta business id", "A system user in that business, and its token"],
    docsUrl: "https://developers.facebook.com/docs/business-management-apis",
    note: "Meta has no separate Business Suite API. What Business Suite does is reached through the Graph API (Pages, Instagram and Business Management), so this entry only keeps the business id and the token.",
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    group: "Publishing",
    usedFor: "Company-page posts and analytics, and ads later.",
    showsUpIn: ["Calendar", "Results"],
    stage: "reserved",
    envKeys: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
    clientFields: ["linkedinOrganizationId"],
    needs: [
      "A LinkedIn developer app",
      "Community Management API access: it must be applied for and approved",
      "Advertising API access, later, for ads",
      "Check LinkedIn's current terms before applying",
    ],
    docsUrl: "https://learn.microsoft.com/en-us/linkedin/marketing/",
    note: "LinkedIn is not yet a publishing platform in ENMO OS (the platforms are Instagram, Facebook and TikTok). Adding it is a later change.",
  },
  {
    id: "tiktok-posting",
    name: "TikTok (Content Posting API)",
    group: "Publishing",
    usedFor: "Publishes videos and photo posts to a client's TikTok account.",
    showsUpIn: ["Calendar", "Approvals", "Results", "Clients (Accounts tab)"],
    stage: "live",
    envKeys: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
    clientFields: [],
    needs: [
      "A TikTok developer app with Login Kit and the Content Posting API",
      "TikTok's audit of the app, so posts can go out public",
    ],
    docsUrl: "https://developers.tiktok.com/doc/content-posting-api-get-started",
    note: "Until TikTok audits the app, posts can only go out private (TIKTOK_APP_AUDITED stays false).",
  },

  // ── Ads ──
  {
    id: "meta-marketing",
    name: "Meta Marketing API",
    group: "Ads",
    usedFor: "Ad reporting now, and approved ad changes later.",
    showsUpIn: ["Results", "Media Buyer plans"],
    stage: "reserved",
    envKeys: META_APP_KEYS,
    clientFields: ["metaAdAccountId"],
    needs: [
      "The same Meta app as Instagram",
      "Permissions: ads_read, ads_management, business_management",
      "App Review and Meta Business Verification (check Meta's current terms before applying)",
      "The client's ad account id (act_ and digits)",
    ],
    docsUrl: "https://developers.facebook.com/docs/marketing-apis",
  },
  {
    id: "meta-ad-library",
    name: "Meta Ad Library API",
    group: "Ads",
    usedFor: "Looks up competitors' ads for Brainstorm.",
    showsUpIn: ["Brainstorm"],
    stage: "reserved",
    envKeys: ["META_AD_LIBRARY_TOKEN"],
    clientFields: [],
    needs: [
      "A confirmed identity on the Meta developer account",
      "An access token for the Ad Library API",
    ],
    docsUrl: "https://www.facebook.com/ads/library/api",
    note: "The API returns all ads only for ads delivered in the EU and UK. Elsewhere it returns only ads about social issues, elections or politics, so for Gulf markets the Ad Library website stays the main source.",
  },
  {
    id: "tiktok-ads",
    name: "TikTok API for Business (ads)",
    group: "Ads",
    usedFor: "Ad reporting, and approved ad changes later, for TikTok campaigns.",
    showsUpIn: ["Results", "Media Buyer plans"],
    stage: "reserved",
    envKeys: ["TIKTOK_BUSINESS_APP_ID", "TIKTOK_BUSINESS_SECRET"],
    clientFields: ["tiktokAdvertiserId"],
    needs: [
      "A TikTok API for Business developer app (check TikTok's current terms before applying)",
      "The client's advertiser id",
    ],
    docsUrl: "https://business-api.tiktok.com/portal/docs",
  },

  // ── Messaging ──
  {
    id: "whatsapp",
    name: "WhatsApp Business Platform (Cloud API)",
    group: "Messaging",
    usedFor: "Sends approval links, reports and alerts to clients.",
    showsUpIn: ["Approvals", "Results", "Command Center"],
    stage: "reserved",
    envKeys: [
      "WHATSAPP_BUSINESS_ACCOUNT_ID",
      "WHATSAPP_PHONE_NUMBER_ID",
      "WHATSAPP_ACCESS_TOKEN",
      "WHATSAPP_WEBHOOK_VERIFY_TOKEN",
    ],
    clientFields: ["whatsappNumber"],
    needs: [
      "A verified business",
      "A dedicated phone number",
      "Approved message templates",
      "Meta bills for the messages (check Meta's current terms before applying)",
    ],
    docsUrl: "https://developers.facebook.com/docs/whatsapp/cloud-api",
  },
  {
    id: "telegram",
    name: "Telegram Bot API",
    group: "Messaging",
    usedFor: "Team alerts and approval pings.",
    showsUpIn: ["Approvals", "Command Center"],
    stage: "reserved",
    envKeys: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_WEBHOOK_SECRET"],
    clientFields: ["telegramChatId"],
    needs: ["A bot created with @BotFather (free)", "A webhook secret of your choosing"],
    docsUrl: "https://core.telegram.org/bots/api",
  },

  // ── Creative ──
  {
    id: "canva",
    name: "Canva Connect API",
    group: "Creative",
    usedFor:
      "Brings a client's designs and brand templates into the Vault, and exports finished designs.",
    showsUpIn: ["ENMO Lab"],
    stage: "reserved",
    envKeys: ["CANVA_CLIENT_ID", "CANVA_CLIENT_SECRET"],
    clientFields: ["canvaBrandTemplateId"],
    needs: [
      "A Canva Connect integration",
      "A Canva Enterprise plan for brand templates and autofill",
    ],
    docsUrl: "https://www.canva.dev/docs/connect/",
    note: "Brand templates and autofill need a Canva Enterprise plan.",
  },

  // ── Files ──
  {
    id: "google-drive",
    name: "Google Drive",
    group: "Files",
    usedFor: "Pulls a client's raw footage from a shared folder and delivers finished files.",
    showsUpIn: ["ENMO Lab", "Uploads"],
    stage: "reserved",
    envKeys: ["GOOGLE_SERVICE_ACCOUNT_JSON"],
    optionalEnvKeys: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
    clientFields: ["googleDriveFolderId"],
    needs: [
      "A Google service account, which the client shares one folder with",
      "Or, for full-Drive read access, a Google OAuth client and Google's review of the restricted scope",
    ],
    docsUrl: "https://developers.google.com/workspace/drive/api",
    note: "A service account that the client shares one folder with avoids Google's restricted-scope review. Full-Drive read access needs that review.",
  },
  {
    id: "cloudflare-r2",
    name: "Cloudflare R2",
    group: "Files",
    usedFor:
      "Stores generated media so Meta and TikTok can fetch it by public link, and client recordings and clips in a private bucket when one is set.",
    showsUpIn: ["ENMO Lab", "Calendar"],
    stage: "live",
    envKeys: ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"],
    optionalEnvKeys: ["R2_PRIVATE_BUCKET"],
    clientFields: [],
    needs: [
      "A Cloudflare account with an R2 bucket and an API token for it",
      "A second bucket with no public domain, for client recordings and clips (R2_PRIVATE_BUCKET)",
    ],
    docsUrl: "https://developers.cloudflare.com/r2/",
    note: "Without R2_PRIVATE_BUCKET, client recordings and rendered clips sit in the public bucket and are protected only by their unguessable link.",
  },

  // ── AI and media ──
  {
    id: "anthropic",
    name: "Anthropic",
    group: "AI and media",
    usedFor: "Runs the agents that plan, write and review the work.",
    showsUpIn: ["The Brief", "Approvals", "Results", "Brainstorm"],
    stage: "live",
    envKeys: ["ANTHROPIC_API_KEY"],
    clientFields: [],
    needs: ["An Anthropic API key"],
    docsUrl: "https://docs.claude.com/en/api/overview",
  },
  {
    id: "higgsfield",
    name: "Higgsfield",
    group: "AI and media",
    usedFor: "Generates the images and video for posts.",
    showsUpIn: ["The Brief", "Approvals", "ENMO Lab"],
    stage: "live",
    envKeys: ["HIGGSFIELD_KEY_ID", "HIGGSFIELD_KEY_SECRET"],
    clientFields: [],
    needs: [
      "A Higgsfield API key (id and secret)",
      "The image model name (a video model is optional)",
    ],
    // The company's site: the API's own documentation address was not checked.
    docsUrl: "https://higgsfield.ai",
  },
  {
    id: "elevenlabs",
    name: "ElevenLabs",
    group: "AI and media",
    usedFor: "Voice-over for reels, and speech-to-text for transcripts.",
    showsUpIn: ["ENMO Lab", "Uploads"],
    stage: "reserved",
    envKeys: ["ELEVENLABS_API_KEY"],
    clientFields: ["elevenLabsVoiceId"],
    needs: ["An ElevenLabs account and API key"],
    docsUrl: "https://elevenlabs.io/docs/api-reference",
    note: "Cloning a real person's voice needs that person's consent.",
  },
];

/** A service's status from which of its settings are present: all required ones is `connected`. */
export function integrationStatus(
  settings: readonly { set: boolean; optional: boolean }[],
): IntegrationStatus {
  const required = settings.filter((setting) => !setting.optional);
  if (required.length > 0 && required.every((setting) => setting.set)) return "connected";
  return settings.some((setting) => setting.set) ? "partial" : "not_set";
}
