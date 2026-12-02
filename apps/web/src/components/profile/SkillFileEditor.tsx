"use client";

import { rich, t } from "@/i18n";
import { SKILL_MAX_CHARS, type ClientDto, type ClientSkillResponse } from "@enmo/shared";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Name } from "@/components/ui/Name";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { UserText } from "@/components/ui/UserText";
import { RelativeTime } from "@/components/ui/time";
import { EditorForm, EditorSection, SaveBar } from "@/components/clients/EditorFrame";
import { useClientSkill, useSaveSkill } from "@/hooks/useClientProfile";
import { errorMessage } from "@/lib/api";
import { SkillHistory } from "./SkillHistory";
import { SKILL_SOURCE_LABEL, skillIsDirty, skillTemplate } from "./profile-model";

/*
 * The client's skill file: Markdown that every agent reads about the client before it writes. Saving
 * makes a new version; the Analyst adds to it each week and the website scan can start it. A save
 * made from an out-of-date copy is refused by the API, so the screen says when a newer version
 * arrived rather than letting it be overwritten.
 */

export function SkillFileEditor({
  client,
  readOnlyReason,
}: {
  client: ClientDto;
  /** Why the viewer can't change this client; null if they can. */
  readOnlyReason: string | null;
}) {
  const skill = useClientSkill(client.id);

  if (skill.data) {
    return <SkillForm client={client} data={skill.data} readOnlyReason={readOnlyReason} />;
  }
  if (skill.isError) {
    return (
      <div className="flex flex-col items-start gap-4">
        <FormAlert>{errorMessage(skill.error)}</FormAlert>
        <Button onClick={() => void skill.refetch()}>{t("Try again")}</Button>
      </div>
    );
  }
  return (
    <LoadingRegion label={t("Loading the skill file")}>
      <Skeleton className="h-96 w-full rounded-xl" />
    </LoadingRegion>
  );
}

function SkillForm({
  client,
  data,
  readOnlyReason,
}: {
  client: ClientDto;
  data: ClientSkillResponse;
  readOnlyReason: string | null;
}) {
  const toast = useToast();
  const save = useSaveSkill(client.id);
  const saved = data.current;
  const savedVersion = saved?.version ?? 0;

  // What the person has typed, and the version it started from. Until they change the text the box
  // simply shows the saved version, so a version saved by someone else (or the Analyst) shows up by
  // itself; once they have edits, a newer version is flagged instead of replacing them.
  const [edit, setEdit] = useState<{ base: number; baseText: string; text: string } | null>(null);
  const [note, setNote] = useState("");
  const dirty = edit !== null && skillIsDirty(edit.text, edit.baseText);
  const view = dirty
    ? edit
    : { base: savedVersion, baseText: saved?.content ?? "", text: saved?.content ?? "" };
  const newer = dirty && saved !== null && saved.version > edit.base ? saved : null;
  const type = (text: string) => setEdit({ base: view.base, baseText: view.baseText, text });

  function submit() {
    save.mutate(
      { content: view.text, note: note.trim(), baseVersion: view.base },
      {
        onSuccess: (next) => {
          setEdit(null);
          setNote("");
          toast.success(
            t("Skill file saved"),
            t("Version {version} is what the agents read now.", { version: next.version }),
          );
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-12">
      <EditorForm onSubmit={submit}>
        <EditorSection
          title={t("Skill file")}
          description={
            <>
              {rich(
                "What every agent reads about {client} before it writes: what the business does, who it serves, how it sounds, what to say and what to avoid. Plain Markdown. Each save makes a new version, and earlier ones stay in the list below.",
                { client: <UserText>{client.name}</UserText> },
              )}
            </>
          }
        >
          {saved ? (
            <p className="text-xs text-steel">
              {rich("Version {version} · {source}{detail} · {time}", {
                version: saved.version,
                source: SKILL_SOURCE_LABEL[saved.source],
                detail: saved.createdBy ? (
                  <>
                    {" "}
                    · <Name>{saved.createdBy.name}</Name>
                  </>
                ) : null,
                time: <RelativeTime iso={saved.createdAt} />,
              })}
            </p>
          ) : (
            <p className="text-xs text-steel">
              {t("No skill file yet. Write one, or read the website below to get a first draft.")}
            </p>
          )}
          {newer && dirty ? (
            <FormAlert>
              <span className="flex flex-wrap items-center gap-3">
                {/* One span, so the name's <bdi> doesn't become a flex item of its own. */}
                <span>
                  {rich(
                    "Version {version}{detail} was saved while you were editing. Saving is refused until you load it, which replaces your changes.",
                    {
                      version: newer.version,
                      detail: newer.createdBy ? (
                        <>
                          {" "}
                          (<Name>{newer.createdBy.name}</Name>)
                        </>
                      ) : (
                        ` (${SKILL_SOURCE_LABEL[newer.source]})`
                      ),
                    },
                  )}
                </span>
                <Button size="sm" onClick={() => setEdit(null)}>
                  {rich("Load version {version}", { version: newer.version })}
                </Button>
              </span>
            </FormAlert>
          ) : null}
          <Textarea
            label={t("Skill file")}
            labelHidden
            value={view.text}
            onChange={(event) => type(event.target.value)}
            rows={20}
            maxLength={SKILL_MAX_CHARS}
            showCount
            disabled={readOnlyReason !== null}
            spellCheck
            textareaClassName="font-mono text-[13px] leading-relaxed"
          />
          {view.text.trim() === "" && !readOnlyReason ? (
            <Button
              variant="ghost"
              size="sm"
              className="w-fit"
              onClick={() => type(skillTemplate(client.name))}
            >
              {t("Start from the usual sections")}
            </Button>
          ) : null}
          {readOnlyReason === null ? (
            <Input
              label={t("What changed (optional)")}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={200}
              placeholder={t("Added the opening hours")}
            />
          ) : null}
        </EditorSection>
        <SaveBar
          dirty={dirty}
          saving={save.isPending}
          error={save.isError ? errorMessage(save.error) : null}
          invalid={newer !== null && dirty}
          saveLabel={t("Save as a new version")}
          onDiscard={() => setEdit(null)}
          readOnlyReason={readOnlyReason}
        />
      </EditorForm>

      <SkillHistory client={client} history={data.history} readOnlyReason={readOnlyReason} />
    </div>
  );
}
