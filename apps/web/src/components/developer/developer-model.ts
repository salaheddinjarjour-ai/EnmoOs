import type { CapabilitiesResponse } from "@enmo/shared";

/* The Developer tab (/developer): its sub-tabs, kept in the address as ?tab=, and the plain rows of its Status. */

export type DeveloperTab = "status" | "integrations" | "usage" | "updates";

export const DEVELOPER_TABS: ReadonlyArray<{ id: DeveloperTab; label: string }> = [
  { id: "status", label: "Status" },
  { id: "integrations", label: "Integrations" },
  { id: "usage", label: "Usage" },
  { id: "updates", label: "Updates" },
];

/** The tab the address names; anything else is Status. */
export function developerTabOf(value: string | null): DeveloperTab {
  return DEVELOPER_TABS.find((tab) => tab.id === value)?.id ?? "status";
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
      label: "Model",
      value:
        capabilities.llm.provider === "mock"
          ? "A stand-in (test answers, Claude isn't called)"
          : `${capabilities.llm.provider} · ${capabilities.llm.model}`,
    },
    {
      label: "Images",
      value:
        capabilities.visual.provider === "mock"
          ? "A stand-in (placeholder images)"
          : capabilities.visual.provider,
    },
    {
      label: "Transcripts",
      value: !capabilities.transcription
        ? "Not reported (the API runs an older version)"
        : capabilities.transcription.provider === "mock"
          ? "A stand-in (sample text, not what was said)"
          : "OpenAI-compatible service",
    },
    {
      label: "Publishing",
      value:
        capabilities.publish.mode === "dry-run"
          ? "Dry run (nothing is posted)"
          : "Live (posts go out on the connected accounts)",
    },
    { label: "File storage", value: capabilities.storage.driver },
    {
      label: "Recordings private",
      value: capabilities.storage.footagePrivate
        ? "Yes"
        : "No (they sit in the public bucket, protected only by an unguessable link)",
    },
  ];
}
