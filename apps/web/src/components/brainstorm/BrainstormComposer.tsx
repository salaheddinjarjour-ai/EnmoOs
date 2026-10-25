"use client";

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
 * The add box: a note, a link, an image by address, or a voice note, for the picked client. A
 * link's preview is asked of its provider while it saves, so a link takes a moment longer; a
 * provider that doesn't answer costs only the preview.
 */

const MODES: readonly BrainstormKind[] = ["NOTE", "LINK", "IMAGE", "VOICE"];

export function BrainstormComposer({
  clientId,
  clientName,
}: {
  /** The client to add to; null on the "All clients" board, where there is nowhere to add. */
  clientId: string | null;
  clientName: string | null;
}) {
  const toast = useToast();
  const canUpload = useCan("uploads.write");
  const create = useCreateBrainstormItem();
  const [mode, setMode] = useState<BrainstormKind>("NOTE");
  const [address, setAddress] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");

  if (clientId === null) {
    return (
      <p className="mb-6 rounded-xl border border-dashed border-line px-4 py-3 text-sm text-steel">
        Pick a client on the left to add notes, links, images and voice notes to its notebook.
      </p>
    );
  }

  const modes = MODES.filter((item) => item !== "VOICE" || canUpload);
  const needsAddress = mode === "LINK" || mode === "IMAGE";
  const ready = mode === "NOTE" ? text.trim() !== "" : address.trim() !== "";

  function saved() {
    setAddress("");
    setTitle("");
    setText("");
    create.reset();
    toast.success(`Saved to ${clientName ?? "the"} notebook`);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || clientId === null) return;
    const body: CreateBrainstormItemInput =
      mode === "NOTE"
        ? { clientId, kind: "NOTE", title, text }
        : mode === "LINK"
          ? { clientId, kind: "LINK", url: withScheme(address), title, text }
          : { clientId, kind: "IMAGE", url: withScheme(address), title, text };
    create.mutate(body, { onSuccess: saved });
  }

  return (
    <section
      aria-label="Add to the notebook"
      className="mb-6 rounded-xl border border-line bg-panel p-4"
    >
      <div
        role="tablist"
        aria-label="What to add"
        className="mb-4 flex w-fit max-w-full gap-1 overflow-x-auto rounded-full border border-line p-1"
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
              "h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors duration-200",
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
              label={mode === "LINK" ? "Link" : "Image address"}
              inputMode="url"
              autoComplete="off"
              placeholder={
                mode === "LINK"
                  ? "Paste a YouTube, Instagram, TikTok or any other link"
                  : "https://…"
              }
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          ) : null}
          {mode === "NOTE" ? (
            <Input
              label="Title (optional)"
              value={title}
              maxLength={BRAINSTORM_TITLE_MAX_LENGTH}
              onChange={(event) => setTitle(event.target.value)}
            />
          ) : null}
          <Textarea
            label={mode === "NOTE" ? "Note" : "Why it matters (optional)"}
            rows={mode === "NOTE" ? 4 : 2}
            maxLength={BRAINSTORM_TEXT_MAX_LENGTH}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          {create.isError ? <FormAlert>{errorMessage(create.error)}</FormAlert> : null}
          <div className="flex items-center gap-3">
            <Button type="submit" variant="primary" loading={create.isPending} disabled={!ready}>
              {mode === "NOTE" ? "Save note" : mode === "LINK" ? "Save link" : "Save image"}
            </Button>
            {create.isPending && mode === "LINK" ? (
              <span className="text-xs text-steel" role="status">
                Fetching the preview…
              </span>
            ) : null}
          </div>
        </form>
      )}
    </section>
  );
}
