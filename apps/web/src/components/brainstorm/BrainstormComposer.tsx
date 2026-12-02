"use client";

import { t } from "@/i18n";
import {
  BRAINSTORM_TEXT_MAX_LENGTH,
  BRAINSTORM_TITLE_MAX_LENGTH,
  type BrainstormKind,
  type CreateBrainstormItemInput,
} from "@enmo/shared";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { useCreateBrainstormItem } from "@/hooks/useBrainstorm";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { BrainstormVoice } from "./BrainstormVoice";
import { KIND_LABEL, withScheme } from "./brainstorm-model";

/*
 * "Capture an idea": a note, a link, an image by address, or a voice note, for the client in the
 * client bar (the screen shows it only once one is chosen). A link's preview is asked of its
 * provider while it saves, so a link takes a moment longer; a provider that doesn't answer costs
 * only the preview.
 */

const MODES: readonly BrainstormKind[] = ["NOTE", "LINK", "IMAGE", "VOICE"];

export function BrainstormComposer({
  clientId,
  clientName,
}: {
  /** The client the idea is for: the one in the client bar. */
  clientId: string;
  clientName: string;
}) {
  const toast = useToast();
  const canUpload = useCan("uploads.write");
  const create = useCreateBrainstormItem();
  const [mode, setMode] = useState<BrainstormKind>("NOTE");
  const [address, setAddress] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");

  const modes = MODES.filter((item) => item !== "VOICE" || canUpload);
  const needsAddress = mode === "LINK" || mode === "IMAGE";
  const ready = mode === "NOTE" ? text.trim() !== "" : address.trim() !== "";

  function saved() {
    setAddress("");
    setTitle("");
    setText("");
    create.reset();
    toast.success(t("Idea saved for {clientName}", { clientName }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    const body: CreateBrainstormItemInput =
      mode === "NOTE"
        ? { clientId, kind: "NOTE", title, text }
        : mode === "LINK"
          ? { clientId, kind: "LINK", url: withScheme(address), title, text }
          : { clientId, kind: "IMAGE", url: withScheme(address), title, text };
    create.mutate(body, { onSuccess: saved });
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label={t("What to add")}
        className="mb-4 flex w-fit max-w-full flex-wrap gap-1 rounded-[1.25rem] border border-line p-1"
      >
        {modes.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={mode === item}
            onClick={() => {
              setMode(item);
              create.reset();
            }}
            className={cx(
              "h-8 shrink-0 rounded-full px-3.5 pointer-coarse:h-10 text-[13px] font-medium transition-colors duration-200",
              mode === item
                ? "bg-paper text-void"
                : "text-steel hover:bg-paper/[0.05] hover:text-paper",
            )}
          >
            {KIND_LABEL[item]}
          </button>
        ))}
      </div>

      {mode === "VOICE" ? (
        <BrainstormVoice key={clientId} clientId={clientId} onSaved={saved} />
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          {needsAddress ? (
            <Input
              label={mode === "LINK" ? t("Link") : t("Image address")}
              dir="ltr"
              inputMode="url"
              autoComplete="off"
              placeholder={
                mode === "LINK"
                  ? t("Paste a YouTube, Instagram, TikTok or any other link")
                  : "https://…"
              }
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          ) : null}
          {mode === "NOTE" ? (
            <Input
              label={t("Title (optional)")}
              dir="auto"
              value={title}
              maxLength={BRAINSTORM_TITLE_MAX_LENGTH}
              onChange={(event) => setTitle(event.target.value)}
            />
          ) : null}
          <Textarea
            label={mode === "NOTE" ? t("Note") : t("Why it matters (optional)")}
            dir="auto"
            rows={mode === "NOTE" ? 4 : 2}
            maxLength={BRAINSTORM_TEXT_MAX_LENGTH}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          {create.isError ? <FormAlert>{errorMessage(create.error)}</FormAlert> : null}
          <div className="flex items-center gap-3">
            <Button type="submit" variant="primary" loading={create.isPending} disabled={!ready}>
              {mode === "NOTE"
                ? t("Save note")
                : mode === "LINK"
                  ? t("Save link")
                  : t("Save image")}
            </Button>
            {create.isPending && mode === "LINK" ? (
              <span className="text-xs text-steel" role="status">
                {t("Fetching the preview…")}
              </span>
            ) : null}
          </div>
        </form>
      )}
    </div>
  );
}
