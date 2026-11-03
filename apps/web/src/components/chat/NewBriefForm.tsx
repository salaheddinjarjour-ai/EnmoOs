"use client";

import { LOGO_REQUEST } from "@enmo/shared";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cx } from "@/components/ui/cx";
import { VoiceNoteButton } from "@/components/uploads/VoiceNoteButton";
import { useCreateCampaign } from "@/hooks/useCampaigns";
import { errorMessage } from "@/lib/api";
import { MessageField } from "./MessageField";

/*
 * "New brief": the first turn of a campaign, in plain words, for the client picked above it (or
 * none: the Manager can tell from the brief, or asks in its one question). The thread opens as
 * soon as the campaign exists and the Manager answers there.
 */

export function NewBriefForm({
  clientId,
  clientName,
  initialText,
  autoFocus,
  insert,
  className,
}: {
  /** The client picked above the composer; null lets the Manager work it out. */
  clientId: string | null;
  clientName?: string;
  /** A new client's notes and brand folder, ready to edit before sending. */
  initialText?: string;
  autoFocus?: boolean;
  /** A starter's opening words, added to whatever is typed. */
  insert?: { key: string; text: string } | null;
  className?: string;
}) {
  const router = useRouter();
  const create = useCreateCampaign();
  const [voiceNote, setVoiceNote] = useState<{ key: string; text: string } | null>(null);

  async function submit(message: string): Promise<boolean> {
    // A logo isn't a post: it has its own short page, wherever the person asks for it.
    if (LOGO_REQUEST.test(message)) {
      router.push(`/logo?text=${encodeURIComponent(message)}`);
      return true;
    }
    try {
      const campaign = await create.mutateAsync({
        message,
        ...(clientId !== null && { clientId }),
      });
      router.push(`/brief/${encodeURIComponent(campaign.id)}`);
      return true;
    } catch {
      return false;
    }
  }

  return (
    <MessageField
      label="What do you want to make?"
      labelHidden
      placeholder={
        clientName
          ? `What should we make for ${clientName}? For example: an Instagram post about the new menu.`
          : "For example: an Instagram post about our cold drinks."
      }
      submitLabel="Make it"
      pending={create.isPending}
      error={create.isError ? errorMessage(create.error) : null}
      onSubmit={submit}
      rows={3}
      autoFocus={autoFocus}
      initialText={initialText}
      insert={Number(insert?.key ?? 0) > Number(voiceNote?.key ?? 0) ? insert : voiceNote}
      toolbar={
        <VoiceNoteButton
          clientId={clientId}
          onUse={(text) => setVoiceNote({ key: `${Date.now()}`, text })}
        />
      }
      className={cx("w-full text-left", className)}
    />
  );
}
