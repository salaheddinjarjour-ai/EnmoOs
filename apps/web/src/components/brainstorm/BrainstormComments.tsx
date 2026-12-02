"use client";

import { t } from "@/i18n";
import { BRAINSTORM_COMMENT_MAX_LENGTH, type BrainstormItemDto } from "@enmo/shared";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { RelativeTime } from "@/components/ui/time";
import { useAddBrainstormComment, useBrainstormComments } from "@/hooks/useBrainstorm";
import { errorMessage } from "@/lib/api";

/* The conversation under one card: oldest first, with a box to add to it. */
export function BrainstormComments({
  item,
  canWrite,
}: {
  item: BrainstormItemDto;
  canWrite: boolean;
}) {
  const comments = useBrainstormComments(item.id, item.client.id);
  const add = useAddBrainstormComment();
  const [text, setText] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    add.mutate(
      { id: item.id, clientId: item.client.id, text: trimmed },
      { onSuccess: () => setText("") },
    );
  }

  return (
    <div className="mt-3 border-t border-line pt-3">
      {comments.isPending ? (
        <LoadingRegion label={t("Loading comments")}>
          <Skeleton className="h-10 w-full rounded-lg" />
        </LoadingRegion>
      ) : comments.isError ? (
        <FormAlert>{errorMessage(comments.error)}</FormAlert>
      ) : comments.data.length === 0 ? (
        <p className="text-xs text-steel">{t("No comments yet.")}</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {comments.data.map((comment) => (
            <li key={comment.id} className="text-sm">
              <p className="flex items-baseline gap-2 text-xs text-steel">
                <span dir="auto" className="font-medium text-paper">
                  {comment.author.name}
                </span>
                <RelativeTime iso={comment.createdAt} />
              </p>
              <p dir="auto" className="whitespace-pre-wrap break-words text-paper/90">
                {comment.text}
              </p>
            </li>
          ))}
        </ul>
      )}

      {canWrite ? (
        <form onSubmit={submit} className="mt-3 flex flex-col gap-2">
          <Textarea
            label={t("Add a comment")}
            labelHidden
            placeholder={t("Add a comment")}
            dir="auto"
            rows={2}
            textareaClassName="min-h-16"
            maxLength={BRAINSTORM_COMMENT_MAX_LENGTH}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          {add.isError ? <FormAlert>{errorMessage(add.error)}</FormAlert> : null}
          <div>
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              loading={add.isPending}
              disabled={text.trim() === ""}
            >
              {t("Comment")}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
