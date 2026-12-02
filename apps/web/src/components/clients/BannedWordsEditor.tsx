"use client";

import { t } from "@/i18n";
import { BANNED_WORDS_MAX, type ClientDto } from "@enmo/shared";
import { useState } from "react";
import { ChipInput } from "@/components/ui/ChipInput";
import { useToast } from "@/components/ui/Toast";
import { useUpdateClient } from "@/hooks/useClients";
import { errorMessage } from "@/lib/api";
import { EditorForm, EditorSection, SaveBar } from "./EditorFrame";

/** Banned words tab: a chip editor over Client.bannedWords, saved with PATCH. */
export function BannedWordsEditor({
  client,
  readOnlyReason,
}: {
  client: ClientDto;
  readOnlyReason: string | null;
}) {
  const toast = useToast();
  const update = useUpdateClient(client.id);
  const [saved, setSaved] = useState<string[]>(() => [...client.bannedWords]);
  const [words, setWords] = useState<string[]>(saved);

  const dirty = words.join("\u0000") !== saved.join("\u0000");

  function save() {
    update.mutate(
      { bannedWords: words },
      {
        onSuccess: (next) => {
          setSaved(next.bannedWords);
          setWords(next.bannedWords);
          toast.success(
            t("Banned words saved"),
            t("{count} on the list for {client}.", {
              count: next.bannedWords.length,
              client: next.name,
            }),
          );
        },
      },
    );
  }

  return (
    <EditorForm onSubmit={save}>
      <EditorSection
        title={t("Never say")}
        description={
          <>
            {t(
              "The Copywriter steers clear of these, QA flags any draft that slips, and publishing refuses a caption that contains one. Matching ignores case; phrases work too.",
            )}
          </>
        }
      >
        <ChipInput
          label={t("Banned words")}
          value={words}
          onChange={setWords}
          disabled={readOnlyReason !== null}
          max={BANNED_WORDS_MAX}
          maxLength={100}
          placeholder={t(
            "Type a word or phrase, then Enter (paste a comma-separated list to add many)",
          )}
        />
      </EditorSection>
      <SaveBar
        dirty={dirty}
        saving={update.isPending}
        error={update.isError ? errorMessage(update.error) : null}
        saveLabel={t("Save banned words")}
        onDiscard={() => setWords(saved)}
        readOnlyReason={readOnlyReason}
      />
    </EditorForm>
  );
}
