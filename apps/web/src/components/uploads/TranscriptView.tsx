"use client";

import { rich, t, tMessage } from "@/i18n";
import { FormAlert } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { useTranscript } from "@/hooks/useUploads";
import { errorMessage } from "@/lib/api";
import { SampleTranscriptNote } from "./SampleTranscriptNote";
import { formatClock, transcriptLanguage } from "./upload-model";

/*
 * A transcript, line by line with the time each stretch starts. Each line takes its own direction,
 * so Arabic reads right to left beside English; a provider that gave no segments shows the plain text.
 */

export function TranscriptView({ uploadId }: { uploadId: string }) {
  const transcript = useTranscript(uploadId);

  if (transcript.isPending) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  }
  if (transcript.isError) return <FormAlert>{errorMessage(transcript.error)}</FormAlert>;

  const { segments, text, language, provider, error } = transcript.data;
  if (error) return <FormAlert>{tMessage(error)}</FormAlert>;
  if (!text && segments.length === 0) {
    return <p className="text-sm text-steel">{t("Nothing was said in this recording.")}</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-steel">
        {language
          ? rich("Language: {language} · made by {provider}", {
              language: transcriptLanguage(language),
              provider,
            })
          : rich("made by {provider}", { provider })}
      </p>
      <SampleTranscriptNote transcript={transcript.data} />
      {segments.length > 0 ? (
        <ol className="flex flex-col gap-2">
          {segments.map((segment) => (
            <li key={segment.startMs} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-3">
              <span className="pt-0.5 text-xs tabular-nums text-steel">
                {formatClock(segment.startMs)}
              </span>
              <span dir="auto" className="text-sm leading-relaxed text-paper">
                {segment.text}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p dir="auto" className="whitespace-pre-line text-sm leading-relaxed text-paper">
          {text}
        </p>
      )}
    </div>
  );
}
