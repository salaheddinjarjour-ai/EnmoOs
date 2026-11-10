import type { TranscriptSummaryDto } from "@enmo/shared";
import { cx } from "@/components/ui/cx";
import { sampleTranscriptLine } from "./upload-model";

/*
 * The one line a sample transcript (no transcription service, see upload-model) carries wherever it
 * shows as ready: on the Footage shelf's card, in its transcript, beside a voice note. Nothing for a
 * real transcript.
 */
export function SampleTranscriptNote({
  transcript,
  className,
}: {
  transcript: Pick<TranscriptSummaryDto, "status" | "provider"> | null | undefined;
  className?: string;
}) {
  const line = sampleTranscriptLine(transcript);
  if (!line) return null;
  return <p className={cx("text-xs leading-snug text-amber-200", className)}>{line}</p>;
}
