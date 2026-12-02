"use client";

import { t, tMessage, tPlural } from "@/i18n";
import { ONBOARDING_LIMITS, type ClientDto, type OnboardingProposalDto } from "@enmo/shared";
import { useRef, useState } from "react";
import { EditorSection } from "@/components/clients/EditorFrame";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import {
  useAnswerOnboarding,
  useOnboarding,
  useRequestOnboarding,
} from "@/hooks/useClientOnboarding";
import { errorMessage } from "@/lib/api";
import { CLIENT_FILE_ACCEPT, uploadClientFiles, uploadFailuresLine } from "./client-files";
import {
  SOURCE_WORDS,
  isRunActive,
  latestProposal,
  nextAction,
  proposalToReview,
  statusLine,
} from "./onboarding-model";
import { OnboardingReview } from "./OnboardingReview";

/*
 * Onboarding (roadmap item 2): the agent reads the client's files and website and proposes the
 * profile, each field with its source, and asks for what the material does not say. One line of
 * status, the next action, the details on request. Nothing changes until a person accepts.
 */

export function OnboardingPanel({
  client,
  readOnlyReason,
}: {
  client: ClientDto;
  /** Why the viewer can't change this client; null if they can. */
  readOnlyReason: string | null;
}) {
  const toast = useToast();
  const proposals = useOnboarding(client.id);
  const request = useRequestOnboarding(client.id);
  const input = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState<{ done: number; total: number } | null>(null);

  const canWrite = readOnlyReason === null;
  const list = proposals.data ?? [];
  const active = isRunActive(list);
  const review = proposalToReview(list);
  const latest = latestProposal(list);
  const open = review?.questions.filter((question) => question.answer === null) ?? [];

  async function addFiles(files: FileList | null) {
    const picked = Array.from(files ?? []);
    if (input.current) input.current.value = "";
    if (picked.length === 0) return;
    setSending({ done: 0, total: picked.length });
    const results = await uploadClientFiles(client.id, picked, (done, total) =>
      setSending({ done, total }),
    );
    setSending(null);
    const failures = uploadFailuresLine(results);
    if (failures) toast.error(t("Some files did not arrive"), failures);
    else toast.success(t("Files added"), t("The material is read in a moment."));
  }

  return (
    <EditorSection
      title={t("Onboarding")}
      description={t(
        "The agent reads the client's files and website and proposes the profile. Nothing changes until you accept it.",
      )}
    >
      <div role="region" aria-label={t("Onboarding")} className="flex flex-col gap-6">
        {proposals.isError ? (
          <div className="flex flex-col items-start gap-4">
            <FormAlert>{errorMessage(proposals.error)}</FormAlert>
            <Button onClick={() => void proposals.refetch()}>{t("Try again")}</Button>
          </div>
        ) : proposals.isLoading ? (
          <LoadingRegion label={t("Loading the onboarding")}>
            <Skeleton className="h-10 w-full rounded-xl" />
          </LoadingRegion>
        ) : (
          <div className="flex flex-col gap-1">
            <p role="status" className="text-sm text-paper">
              {statusLine(list)}
            </p>
            <p className="text-xs text-steel">{nextAction(list)}</p>
          </div>
        )}

        {canWrite ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={input}
              type="file"
              multiple
              accept={CLIENT_FILE_ACCEPT}
              className="sr-only"
              aria-label={t("Add client files")}
              tabIndex={-1}
              onChange={(event) => void addFiles(event.target.files)}
            />
            <Button
              variant="secondary"
              size="sm"
              loading={sending !== null}
              onClick={() => input.current?.click()}
            >
              {sending
                ? t("Sending {done} of {total}…", { done: sending.done, total: sending.total })
                : t("Add files")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              loading={request.isPending || active}
              onClick={() =>
                request.mutate(undefined, {
                  onSuccess: () =>
                    toast.show({
                      title: t("Reading the material"),
                      description: t("The proposal appears here in a minute."),
                    }),
                })
              }
            >
              {active ? t("Reading") : t("Read the material again")}
            </Button>
          </div>
        ) : (
          <p className="text-xs font-medium text-steel">{readOnlyReason}</p>
        )}
        {request.isError ? <FormAlert>{errorMessage(request.error)}</FormAlert> : null}

        {review && open.length > 0 ? (
          <Questions proposal={review} client={client} canWrite={canWrite} />
        ) : null}

        {review?.fields ? (
          <OnboardingReview
            key={`${review.id}-${review.updatedAt}`}
            proposal={review}
            fields={review.fields}
            client={client}
            canWrite={canWrite}
          />
        ) : null}

        {latest && latest.sources.length > 0 ? <Sources proposal={latest} /> : null}
      </div>
    </EditorSection>
  );
}

/** The questions the material left open: one card, one send. */
function Questions({
  proposal,
  client,
  canWrite,
}: {
  proposal: OnboardingProposalDto;
  client: ClientDto;
  canWrite: boolean;
}) {
  const toast = useToast();
  const answer = useAnswerOnboarding(client.id);
  const open = proposal.questions.filter((question) => question.answer === null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const filled = open.filter((question) => (answers[question.id] ?? "").trim() !== "");

  // The card leaves the screen once every question is answered, and a callback given to mutate()
  // does not fire for an unmounted card; the promise's does.
  function send() {
    void answer
      .mutateAsync({
        proposalId: proposal.id,
        body: {
          answers: filled.map((question) => ({
            id: question.id,
            answer: answers[question.id]!.trim(),
          })),
        },
      })
      .then(() => {
        setAnswers({});
        toast.success(t("Answers filled in"), t("Check the fields below, then accept."));
      })
      .catch(() => undefined);
  }

  return (
    <form
      noValidate
      aria-label={t("Questions")}
      onSubmit={(event) => {
        event.preventDefault();
        if (canWrite && filled.length > 0) send();
      }}
      className="flex flex-col gap-4 rounded-xl border border-line bg-paper/[0.02] p-5"
    >
      <p className="text-sm text-paper">{t("The material does not say:")}</p>
      {open.map((question) => (
        <Textarea
          key={question.id}
          label={<bdi>{question.question}</bdi>}
          rows={2}
          maxLength={ONBOARDING_LIMITS.noteChars}
          value={answers[question.id] ?? ""}
          disabled={!canWrite || answer.isPending}
          onChange={(event) => setAnswers({ ...answers, [question.id]: event.target.value })}
        />
      ))}
      {answer.isError ? <FormAlert>{errorMessage(answer.error)}</FormAlert> : null}
      {canWrite ? (
        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            loading={answer.isPending}
            disabled={filled.length === 0}
          >
            {t("Send answers")}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

/** Everything the run tried to read, on request. */
function Sources({ proposal }: { proposal: OnboardingProposalDto }) {
  return (
    <details className="rounded-xl border border-line px-4 py-3">
      <summary className="cursor-pointer text-sm text-steel">
        {tPlural(proposal.sources.length, {
          one: "Details · {count} source",
          other: "Details · {count} sources",
        })}
      </summary>
      <ul className="mt-3 flex flex-col divide-y divide-line" aria-label={t("Sources")}>
        {proposal.sources.map((source) => {
          const words = SOURCE_WORDS[source.status];
          return (
            <li
              key={`${source.kind}-${source.id}`}
              className="flex flex-wrap items-center gap-2 py-2"
            >
              <Badge tone={words.tone}>{words.label}</Badge>
              <span className="truncate text-sm text-paper text-app-start" dir="auto">
                {source.label}
              </span>
              <span className="text-xs text-steel">{tMessage(source.detail)}</span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
