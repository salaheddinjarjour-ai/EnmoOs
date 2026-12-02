import { t, tList } from "@/i18n";
import type { CapabilitiesResponse } from "@enmo/shared";
import { utcStamp } from "@/components/health/health-model";

/*
 * The Developer tab (/developer): its sub-tabs, kept in the address as ?tab=, and the plain rows of
 * its Status. The Health tab's own words and grouping are in components/health/health-model.ts.
 */

export type DeveloperTab = "status" | "health" | "integrations" | "usage" | "updates";

export const DEVELOPER_TABS: ReadonlyArray<{ id: DeveloperTab; label: string }> = [
  { id: "status", label: t("Status") },
  { id: "health", label: t("Health") },
  { id: "integrations", label: t("Integrations") },
  { id: "usage", label: t("Usage") },
  { id: "updates", label: t("Updates") },
];

/** The tab the address names; anything else is Status. */
export function developerTabOf(value: string | null): DeveloperTab {
  return DEVELOPER_TABS.find((tab) => tab.id === value)?.id ?? "status";
}

/** The API writes a build as "<commit> · 13 Nov 2026 06:14 UTC": its date in the app's language. */
function inThisLanguage(build: string): string {
  const [commit, time = ""] = build.split(" · ");
  const at = new Date(time);
  return Number.isNaN(at.getTime()) ? build : `${commit} · ${utcStamp(at.toISOString())}`;
}

/**
 * Said above the changelog: which build the API runs, as GET /v1/capabilities reports it. Null
 * (nothing is shown) while the runtime isn't read yet, or when an older API doesn't report one.
 */
export function runningBuildLine(capabilities: CapabilitiesResponse | undefined): string | null {
  const build = capabilities?.build;
  if (build === undefined) return null;
  return build === null
    ? t("Running build: not a packaged build")
    : t("Running build: {build}", { build: inThisLanguage(build) });
}

/** Said under the readiness cards: what this page shows, and what it never does. */
export const KEYS_NOTE = t(
  "Keys live in server settings; this page shows readiness, never credentials.",
);

/**
 * set-up: configured on the server (nothing here says it has run); partly: some of it;
 * stand-in: simulated on purpose (a test server); limited: short of the full result.
 */
export type Readiness = "set-up" | "partly" | "stand-in" | "limited";

export interface ReadinessCard {
  id: "image" | "video" | "publishing" | "analytics";
  title: string;
  /** The state in two or three words, for the card's badge. */
  badge: string;
  readiness: Readiness;
  /** One plain sentence saying what that means for the work. */
  note: string;
}

const ENGINE: Readonly<Record<"ffmpeg" | "remotion", string>> = {
  ffmpeg: "ffmpeg",
  remotion: "Remotion",
};

/**
 * Status's four cards (full experience plan, milestone 8): image generation, video generation,
 * publishing and analytics, from GET /v1/capabilities only. A service the server is configured for
 * reads "Set up": the capabilities say what is configured, not that it has run. Publishing is said
 * per platform: in live mode a platform without its app keys still goes out as a test.
 *
 * A real image provider with no video model renders no clips, so the video card says "Stills
 * only" and never that Higgsfield makes the clips; an older API doesn't say whether one is set, and
 * the card stays as it was. A server that leaves test numbers out of Results doesn't say they are
 * marked there.
 */
export function readinessCards(capabilities: CapabilitiesResponse): ReadinessCard[] {
  const standInImages = capabilities.visual.provider === "mock";
  // False only when the API says so: a real provider with no video model (HIGGSFIELD_VIDEO_MODEL).
  const stillsOnly = !standInImages && capabilities.visual.video === false;
  const assembler = capabilities.videoAssembly;
  const dryRun = capabilities.publish.mode === "dry-run";
  const { integrations, tiktok } = capabilities;
  const tiktokKeys = tiktok.configured || integrations.tiktok;
  const live = [
    ...(integrations.meta ? [t("Instagram"), t("Facebook")] : []),
    ...(tiktokKeys ? [t("TikTok")] : []),
  ];
  const asTest = [
    ...(integrations.meta ? [] : [t("Instagram"), t("Facebook")]),
    ...(tiktokKeys ? [] : [t("TikTok")]),
  ];
  const measuredBy = [integrations.meta ? t("Meta") : null, tiktokKeys ? t("TikTok") : null].filter(
    (name): name is string => name !== null,
  );

  const image: ReadinessCard = standInImages
    ? {
        id: "image",
        title: t("Image generation"),
        badge: t("Stand-in images"),
        readiness: "stand-in",
        note: t("Pictures are placeholders: Higgsfield isn't called."),
      }
    : {
        id: "image",
        title: t("Image generation"),
        badge: t("Set up"),
        readiness: "set-up",
        note: t("The server is set up to have Higgsfield make the pictures."),
      };

  const video: ReadinessCard =
    assembler === "noop"
      ? {
          id: "video",
          title: t("Video generation"),
          badge: t("First clip only"),
          readiness: "limited",
          note: stillsOnly
            ? t(
                "No video engine on this server, and no video model is set (HIGGSFIELD_VIDEO_MODEL): a video goes out as the still picture of its first scene, its text only in previews.",
              )
            : t(
                "No video engine on this server: a video goes out as its first scene, its text only in previews.",
              ),
        }
      : standInImages
        ? {
            id: "video",
            title: t("Video generation"),
            badge: t("Stand-in clips"),
            readiness: "stand-in",
            note: t("{engine} is set up to join the scenes, but the clips are placeholders.", {
              engine: ENGINE[assembler],
            }),
          }
        : stillsOnly
          ? {
              id: "video",
              title: t("Video generation"),
              badge: t("Stills only"),
              readiness: "limited",
              note: t(
                "No video model is set on the server (HIGGSFIELD_VIDEO_MODEL), so a video is made of still pictures, joined by {engine}.",
                { engine: ENGINE[assembler] },
              ),
            }
          : {
              id: "video",
              title: t("Video generation"),
              badge: t("Set up"),
              readiness: "set-up",
              note: t(
                "Higgsfield makes the clips and {engine} is set up to join them; nothing here shows it has run.",
                { engine: ENGINE[assembler] },
              ),
            };

  const accounts = t("A client's posts go out only where its account is connected.");
  const publishing: ReadinessCard = dryRun
    ? {
        id: "publishing",
        title: t("Publishing"),
        badge: t("Dry run"),
        readiness: "stand-in",
        note: t("Nothing is posted: each post is checked and simulated."),
      }
    : live.length === 0
      ? {
          id: "publishing",
          title: t("Publishing"),
          badge: t("Test runs only"),
          readiness: "stand-in",
          note: t("No platform's app keys are set, so every post goes out as a test."),
        }
      : {
          id: "publishing",
          title: t("Publishing"),
          badge: asTest.length === 0 ? t("Live##publishing") : t("Partly live"),
          readiness: asTest.length === 0 && (!tiktokKeys || tiktok.audited) ? "set-up" : "partly",
          note: [
            asTest.length > 0
              ? t("Live on {live}; {test} as a test.", { live: tList(live), test: tList(asTest) })
              : t("Live on {live}.", { live: tList(live) }),
            tiktokKeys && !tiktok.audited
              ? t("TikTok shows posts only to the account until it audits the app.")
              : null,
            accounts,
          ]
            .filter(Boolean)
            .join(" "),
        };

  const analytics: ReadinessCard = dryRun
    ? {
        id: "analytics",
        title: t("Analytics"),
        badge: t("Test numbers"),
        readiness: "stand-in",
        // Only an API that says it leaves them out; an older one doesn't say, and showed them.
        note:
          capabilities.simulatedResults === false
            ? t("Test runs get simulated numbers; this server leaves them out of Results.")
            : t("Test runs get simulated numbers, marked as test numbers in Results."),
      }
    : measuredBy.length > 0
      ? {
          id: "analytics",
          title: t("Analytics"),
          badge: t("Set up"),
          readiness: "set-up",
          note: t(
            "The server has keys to read numbers from {platforms}; a test run's numbers are still simulated.",
            { platforms: tList(measuredBy) },
          ),
        }
      : {
          id: "analytics",
          title: t("Analytics"),
          badge: t("Not connected"),
          readiness: "limited",
          note: t("No platform's app keys are set on the server, so posts can't be measured."),
        };

  return [image, video, publishing, analytics];
}

export interface RuntimeRow {
  label: string;
  value: string;
}

/**
 * What GET /v1/capabilities reports, as plain rows: the model, images, transcripts, publishing,
 * files, privacy.
 */
export function runtimeRows(capabilities: CapabilitiesResponse): RuntimeRow[] {
  return [
    {
      label: t("Model"),
      value:
        capabilities.llm.provider === "mock"
          ? t("A stand-in (test answers, Claude isn't called)")
          : `${capabilities.llm.provider} · ${capabilities.llm.model}`,
    },
    {
      label: t("Images"),
      value:
        capabilities.visual.provider === "mock"
          ? t("A stand-in (placeholder images)")
          : capabilities.visual.provider,
    },
    {
      label: t("Transcripts"),
      value: !capabilities.transcription
        ? t("Not reported (the API runs an older version)")
        : capabilities.transcription.provider === "mock"
          ? t("A stand-in (sample text, not what was said)")
          : t("OpenAI-compatible service"),
    },
    {
      label: t("Publishing"),
      value:
        capabilities.publish.mode === "dry-run"
          ? t("Dry run (nothing is posted)")
          : t("Live (posts go out on the connected accounts)"),
    },
    { label: t("File storage"), value: capabilities.storage.driver },
    {
      label: t("Recordings private"),
      value: capabilities.storage.footagePrivate
        ? t("Yes")
        : t("No (they sit in the public bucket, protected only by an unguessable link)"),
    },
  ];
}
