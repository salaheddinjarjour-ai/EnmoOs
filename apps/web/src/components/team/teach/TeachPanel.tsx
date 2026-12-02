"use client";

import { intlLocale, rich, t, tMessage } from "@/i18n";
import {
  AgentName,
  type ApplyTeachRequest,
  type TeachProposalAction,
  type TeamProposalDto,
  type TeamUploadDto,
  type TeamUploadMode,
} from "@enmo/shared";
import { AGENT_LABEL } from "@/i18n/shared";
import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { useApplyUpload, useTeach, useUndoUpload } from "@/hooks/useTeamSkills";
import { errorMessage } from "@/lib/api";
import { SkillBody } from "../SkillBody";
import { LineDiff } from "./LineDiff";
import { ACCEPTED_FILE_TYPES, fileToRequest, titleOfText, UnreadableFile } from "./read-file";
import { commaList } from "@/lib/comma-list";

/*
 * Teach the team (roadmap item 6). Paste notes or drop a PDF, Word, Markdown or text file; the
 * Manager reads it against the notes every agent carries and proposes what each should learn.
 * Auto-assign (the default) applies the proposals at once and ends in one paragraph on who learned
 * what, with Undo for the whole upload. Manual shows the proposals first: the person picks, per
 * proposal, update, add or set aside, and nothing changes until Apply. Material about one client
 * goes to that client's skill file, and the summary says so. One line of status, the next action,
 * details on request.
 */

const STATUS_BADGE: Readonly<Record<TeamUploadDto["status"], { tone: BadgeTone; label: string }>> =
  {
    proposed: { tone: "warning", label: t("Proposed") },
    applied: { tone: "positive", label: t("Applied") },
    undone: { tone: "muted", label: t("Undone") },
  };

const ACTION_LABEL: Readonly<Record<TeachProposalAction, string>> = {
  add: t("New note"),
  update: t("Updated"),
  ignore: t("Set aside##proposal"),
};

/**
 * An upload's summary in the app's language. The API writes it as several sentences in one
 * paragraph (who learned what, what was set aside), so each is looked up by itself, or with the
 * ones after it when they were written together.
 */
function shownSummary(summary: string): string {
  const sentences = summary
    .split(". ")
    .map((sentence, index, all) => (index < all.length - 1 ? `${sentence}.` : sentence));
  const shown: string[] = [];
  for (let from = 0; from < sentences.length;) {
    let until = from + 1;
    let text = sentences[from]!;
    for (let end = from + 1; end <= sentences.length; end += 1) {
      const together = sentences.slice(from, end).join(" ");
      const translated = tMessage(together);
      if (translated === together) continue;
      text = translated;
      until = end;
      break;
    }
    shown.push(text);
    from = until;
  }
  return shown.join(" ");
}

export function TeachPanel({
  uploads,
  canTeach,
  onOpenAgent,
}: {
  uploads: readonly TeamUploadDto[];
  canTeach: boolean;
  onOpenAgent: (agent: AgentName) => void;
}) {
  const toast = useToast();
  const teach = useTeach();
  const [mode, setMode] = useState<TeamUploadMode>("auto");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TeamUploadDto | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // The result card follows the list: an undo from the list shows on the card too.
  const shown = result ? (uploads.find((upload) => upload.id === result.id) ?? result) : null;

  function take(files: FileList | null) {
    const picked = files?.[0];
    if (!picked) return;
    setFile(picked);
    setText("");
    setError(null);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (canTeach) take(event.dataTransfer.files);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const body = file
        ? await fileToRequest(file, mode)
        : { title: titleOfText(text), kind: "text" as const, text, mode };
      const upload = await teach.mutateAsync(body);
      setResult(upload);
      setText("");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      toast.success(
        upload.status === "applied"
          ? t("The team learned from it")
          : t("Proposals are ready to review"),
      );
    } catch (failure) {
      setError(
        failure instanceof UnreadableFile
          ? failure.message
          : errorMessage(failure, t("The material could not be read. Try again.")),
      );
    }
  }

  const ready = canTeach && (file !== null || text.trim().length > 0);

  return (
    <section aria-labelledby="teach-heading" className="flex flex-col gap-6">
      <h2 id="teach-heading" className="sr-only">
        {t("Teach the team")}
      </h2>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
          <div
            onDragOver={(event) => {
              event.preventDefault();
              if (canTeach) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cx(
              "rounded-2xl border bg-panel px-4 py-4 transition-colors duration-200",
              dragging ? "border-enmo/60 bg-enmo/[0.04]" : "border-line",
            )}
          >
            <Textarea
              label={t("Notes for the team")}
              placeholder={t("Paste notes here, or drop a PDF, Word, Markdown or text file")}
              value={text}
              onChange={(event) => setText(event.target.value)}
              disabled={!canTeach || file !== null}
              rows={7}
              textareaClassName="min-h-40"
              aside={
                <label className="cursor-pointer text-xs font-medium text-enmo transition-colors hover:text-enmo-hover">
                  <input
                    ref={fileInput}
                    type="file"
                    accept={ACCEPTED_FILE_TYPES}
                    disabled={!canTeach}
                    onChange={(event) => take(event.target.files)}
                    className="sr-only"
                  />
                  {t("Choose a file")}
                </label>
              }
            />
            {file ? (
              <p className="mt-2 flex items-center gap-2 text-xs text-paper">
                <span className="truncate">{file.name}</span>
                <span className="text-steel">
                  {t("{size} KB", { size: Math.max(1, Math.round(file.size / 1024)) })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFile(null);
                    if (fileInput.current) fileInput.current.value = "";
                  }}
                  className="text-steel underline underline-offset-2 hover:text-paper"
                >
                  {t("Remove")}
                </button>
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              <fieldset className="flex items-center gap-4" disabled={!canTeach}>
                <legend className="sr-only">{t("How to apply what the team learns")}</legend>
                {(["auto", "manual"] as const).map((option) => (
                  <label
                    key={option}
                    className="inline-flex cursor-pointer items-center gap-2 text-sm text-paper"
                  >
                    <input
                      type="radio"
                      name="teach-mode"
                      value={option}
                      checked={mode === option}
                      onChange={() => setMode(option)}
                      className="size-4 accent-enmo"
                    />
                    {option === "auto" ? t("Auto-assign") : t("Manual")}
                  </label>
                ))}
              </fieldset>
              <p className="text-xs text-steel">
                {mode === "auto"
                  ? t("The right agents learn at once; one undo takes the whole upload back.")
                  : t("You pick what each agent learns before anything changes.")}
              </p>
            </div>
          </div>
          {error ? <FormAlert>{error}</FormAlert> : null}
          <div className="flex items-center gap-3">
            <Button type="submit" variant="primary" loading={teach.isPending} disabled={!ready}>
              {t("Teach the team")}
            </Button>
            {!canTeach ? (
              <p className="text-xs text-steel">{t("Managers and admins teach the team.")}</p>
            ) : null}
          </div>
        </form>

        <RecentUploads uploads={uploads} onReview={setResult} canTeach={canTeach} />
      </div>

      {shown ? (
        <UploadResult
          upload={shown}
          canTeach={canTeach}
          onOpenAgent={onOpenAgent}
          onChange={setResult}
        />
      ) : null}
    </section>
  );
}

/* ─── The result ────────────────────────────────────────────────────────────────────────────── */

type Choice = { action: TeachProposalAction; agent: AgentName };

function initialChoices(upload: TeamUploadDto): Record<number, Choice> {
  return Object.fromEntries(
    upload.proposals.map((proposal) => [
      proposal.index,
      { action: proposal.action, agent: proposal.agent },
    ]),
  );
}

function UploadResult({
  upload,
  canTeach,
  onOpenAgent,
  onChange,
}: {
  upload: TeamUploadDto;
  canTeach: boolean;
  onOpenAgent: (agent: AgentName) => void;
  onChange: (upload: TeamUploadDto) => void;
}) {
  const toast = useToast();
  const apply = useApplyUpload();
  const undo = useUndoUpload();
  const [choices, setChoices] = useState<Record<number, Choice>>(() => initialChoices(upload));
  const [details, setDetails] = useState(upload.status === "proposed");
  const [error, setError] = useState<string | null>(null);
  const badge = STATUS_BADGE[upload.status];
  const changed = upload.proposals.filter((proposal) => proposal.applied);

  // A new upload in the card starts from its own proposals.
  const [shownFor, setShownFor] = useState(upload.id);
  if (shownFor !== upload.id) {
    setShownFor(upload.id);
    setChoices(initialChoices(upload));
    setDetails(upload.status === "proposed");
  }

  async function confirm() {
    setError(null);
    const body: ApplyTeachRequest["choices"] = upload.proposals.map((proposal) => {
      const choice = choices[proposal.index] ?? { action: proposal.action, agent: proposal.agent };
      return {
        index: proposal.index,
        action: choice.action,
        ...(choice.action === "add" ? { agent: choice.agent } : {}),
      };
    });
    try {
      const applied = await apply.mutateAsync({ uploadId: upload.id, choices: body });
      onChange(applied);
      setDetails(false);
      toast.success(t("The team learned from it"));
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  async function takeBack() {
    setError(null);
    try {
      const undone = await undo.mutateAsync(upload.id);
      onChange(undone);
      toast.success(t("Undone: the notes are as they were"));
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  return (
    <section
      aria-label={t("What changed")}
      className="flex flex-col gap-4 rounded-2xl border border-line bg-panel px-5 py-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="flex flex-wrap items-center gap-2 text-xs text-steel">
            <span dir="auto" className="truncate font-medium text-paper text-app-start">
              {upload.title}
            </span>
            <Badge tone={badge.tone} dot>
              {badge.label}
            </Badge>
            <span>
              {t("{characters} characters read", {
                characters: upload.characters.toLocaleString(intlLocale("en-US")),
              })}
            </span>
          </p>
          <p dir="auto" className="max-w-3xl text-sm leading-relaxed text-paper text-app-start">
            {shownSummary(upload.summary)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {upload.status === "proposed" && canTeach ? (
            <Button
              variant="primary"
              size="sm"
              loading={apply.isPending}
              onClick={() => void confirm()}
            >
              {t("Apply")}
            </Button>
          ) : null}
          {upload.status === "applied" && canTeach ? (
            <Button size="sm" loading={undo.isPending} onClick={() => void takeBack()}>
              {t("Undo")}
            </Button>
          ) : null}
          {upload.proposals.length > 0 || upload.overview ? (
            <Button variant="ghost" size="sm" onClick={() => setDetails((open) => !open)}>
              {details ? t("Hide details") : t("Details")}
            </Button>
          ) : null}
        </div>
      </div>
      {error ? <FormAlert>{error}</FormAlert> : null}

      {details ? (
        <div className="flex flex-col gap-4 border-t border-line pt-4">
          {upload.overview ? (
            <p dir="auto" className="text-sm leading-relaxed text-steel text-app-start">
              {upload.overview}
            </p>
          ) : null}
          {upload.about === "client" && upload.client ? (
            <p className="text-sm text-steel">
              {upload.routedSkillVersion
                ? rich("Routed to {client}'s skill file (version {version}).", {
                    client: <UserText>{upload.client.name}</UserText>,
                    version: upload.routedSkillVersion,
                  })
                : rich("Routed to {client}'s skill file.", {
                    client: <UserText>{upload.client.name}</UserText>,
                  })}
            </p>
          ) : null}
          {upload.proposals.length > 0 ? (
            <ul aria-label={t("Proposals")} className="flex flex-col gap-3">
              {upload.proposals.map((proposal) => (
                <ProposalRow
                  key={proposal.index}
                  proposal={proposal}
                  editable={upload.status === "proposed" && canTeach}
                  choice={
                    choices[proposal.index] ?? { action: proposal.action, agent: proposal.agent }
                  }
                  onChoice={(choice) =>
                    setChoices((current) => ({ ...current, [proposal.index]: choice }))
                  }
                  onOpenAgent={onOpenAgent}
                />
              ))}
            </ul>
          ) : null}
          {upload.status === "applied" && changed.length === 0 && upload.about === "house" ? (
            <p className="text-xs text-steel">{t("No note was changed.")}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ProposalRow({
  proposal,
  editable,
  choice,
  onChoice,
  onOpenAgent,
}: {
  proposal: TeamProposalDto;
  editable: boolean;
  choice: Choice;
  onChoice: (choice: Choice) => void;
  onOpenAgent: (agent: AgentName) => void;
}) {
  const proposed = proposal.action;
  const shownAction = editable ? choice.action : proposal.action;
  const agents = proposal.applied || !editable ? proposal.agents : [choice.agent];
  const [open, setOpen] = useState(false);
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex items-center -space-x-1.5">
            {agents.map((agent) => (
              <AgentAvatar key={agent} agent={agent} size="sm" />
            ))}
          </span>
          <span className="min-w-0 truncate text-sm font-medium text-paper">
            {proposal.title ? (
              <UserText>{proposal.title}</UserText>
            ) : (
              commaList(agents.map((agent) => AGENT_LABEL[agent]))
            )}
          </span>
          <Badge
            tone={shownAction === "ignore" ? "muted" : proposal.applied ? "positive" : "neutral"}
          >
            {ACTION_LABEL[shownAction]}
          </Badge>
        </div>
        {editable && proposed !== "ignore" ? (
          <div className="flex items-center gap-2">
            {proposed === "add" && choice.action === "add" ? (
              <Select
                label={t("Agent for {proposal}", { proposal: proposal.title })}
                labelHidden
                value={choice.agent}
                onChange={(event) =>
                  onChoice({ ...choice, agent: AgentName.parse(event.target.value) })
                }
                options={AgentName.options.map((agent) => ({
                  value: agent,
                  label: AGENT_LABEL[agent],
                }))}
                selectClassName="h-8 text-xs"
              />
            ) : null}
            <Select
              label={t("What to do with {proposal}", { proposal: proposal.title })}
              labelHidden
              value={choice.action}
              onChange={(event) =>
                onChoice({
                  ...choice,
                  action: event.target.value === "ignore" ? "ignore" : proposed,
                })
              }
              options={[
                {
                  value: proposed,
                  label: proposed === "update" ? t("Update the note") : t("Add the note"),
                },
                { value: "ignore", label: t("Set aside") },
              ]}
              selectClassName="h-8 text-xs"
            />
          </div>
        ) : null}
      </div>
      {proposal.reason && (shownAction === "ignore" || !proposal.applied) ? (
        <p dir="auto" className="text-xs leading-relaxed text-steel text-app-start">
          {tMessage(proposal.reason)}
        </p>
      ) : null}
      {proposal.action !== "ignore" && proposal.body ? (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setOpen((current) => !current)}
            className="w-fit text-xs font-medium text-steel transition-colors hover:text-paper"
          >
            {open
              ? t("Hide the note")
              : proposal.action === "update"
                ? t("Show what changed")
                : t("Show the note")}
          </button>
          {open ? (
            proposal.action === "update" && proposal.previousBody !== null ? (
              <LineDiff before={proposal.previousBody} after={proposal.body} />
            ) : (
              <SkillBody body={proposal.body} />
            )
          ) : null}
          {proposal.applied ? (
            <button
              type="button"
              onClick={() => onOpenAgent(proposal.agent)}
              className="w-fit text-xs font-medium text-enmo transition-colors hover:text-enmo-hover"
            >
              {t("See it on the {agent}'s card", { agent: AGENT_LABEL[proposal.agent] })}
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/* ─── Recent uploads ────────────────────────────────────────────────────────────────────────── */

function timeAgo(iso: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (seconds < 60) return t("just now");
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t("{count} min ago", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("{count} h ago", { count: hours });
  return new Date(iso).toLocaleDateString(intlLocale("en-GB"), { day: "numeric", month: "short" });
}

function RecentUploads({
  uploads,
  canTeach,
  onReview,
}: {
  uploads: readonly TeamUploadDto[];
  canTeach: boolean;
  onReview: (upload: TeamUploadDto) => void;
}) {
  const toast = useToast();
  const undo = useUndoUpload();
  return (
    <aside aria-labelledby="recent-uploads" className="flex flex-col gap-3">
      <h3 id="recent-uploads" className="text-xs font-medium text-steel">
        {t("Recent uploads")}
      </h3>
      {uploads.length === 0 ? (
        <p className="text-sm text-steel">{t("Nothing taught yet.")}</p>
      ) : (
        <ul aria-label={t("Recent uploads")} className="flex flex-col gap-2">
          {uploads.map((upload) => {
            const badge = STATUS_BADGE[upload.status];
            return (
              <li
                key={upload.id}
                className="flex flex-col gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    dir="auto"
                    className="min-w-0 truncate text-sm font-medium text-paper text-app-start"
                  >
                    {upload.title}
                  </span>
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                </div>
                <p
                  dir="auto"
                  className="line-clamp-2 text-xs leading-relaxed text-steel text-app-start"
                >
                  {shownSummary(upload.summary)}
                </p>
                <div className="flex items-center justify-between gap-2 text-xs text-steel">
                  <span>
                    {timeAgo(upload.createdAt)}
                    {upload.createdBy ? (
                      <>
                        {" · "}
                        <UserText>{upload.createdBy.name}</UserText>
                      </>
                    ) : null}
                  </span>
                  <span className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onReview(upload)}
                      className="font-medium text-enmo transition-colors hover:text-enmo-hover"
                    >
                      {upload.status === "proposed" ? t("Review") : t("Details")}
                    </button>
                    {upload.status === "applied" && canTeach ? (
                      <button
                        type="button"
                        disabled={undo.isPending}
                        onClick={() =>
                          void undo.mutateAsync(upload.id).then(
                            () => toast.success(t("Undone: the notes are as they were")),
                            (failure: unknown) => toast.error(errorMessage(failure)),
                          )
                        }
                        className="font-medium text-steel underline underline-offset-2 transition-colors hover:text-paper disabled:opacity-50"
                      >
                        {t("Undo")}
                      </button>
                    ) : null}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
