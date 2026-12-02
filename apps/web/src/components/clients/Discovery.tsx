"use client";

import { t, tMessage } from "@/i18n";
import {
  ClientDiscovery,
  DiscoveryCsvError,
  isBlankAnswer,
  parseDiscoveryCsv,
  profileFromDiscovery,
  type ClientDto,
  type DiscoveryAnswer,
  type DiscoveryProfile,
} from "@enmo/shared";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { formatDate } from "@/components/ui/time";
import { useToast } from "@/components/ui/Toast";
import { useUpdateClient } from "@/hooks/useClients";
import { errorMessage } from "@/lib/api";
import { discoveryNotes } from "./discovery-model";

/*
 * The client's discovery questionnaire: the team fills it in the first meeting and exports the
 * sheet as CSV. Importing it keeps every answer on the client (the agents read them) and, for a
 * new client, drafts its profile from them.
 */

/** Reads a questionnaire CSV the user picks. */
export function DiscoveryFileButton({
  label,
  onImport,
  disabled = false,
}: {
  label: string;
  onImport: (discovery: ClientDiscovery, profile: DiscoveryProfile) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  async function read(file: File) {
    try {
      const answers = parseDiscoveryCsv(await file.text());
      const discovery = ClientDiscovery.parse({
        source: file.name.slice(0, 200),
        importedAt: new Date().toISOString(),
        answers,
      });
      setError(null);
      onImport(discovery, profileFromDiscovery(answers));
    } catch (cause) {
      setError(
        cause instanceof DiscoveryCsvError
          ? tMessage(cause.message)
          : t(
              "That file couldn't be read as a questionnaire. Export the sheet as CSV and try again.",
            ),
      );
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        aria-label={label}
        className="sr-only"
        disabled={disabled}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void read(file);
        }}
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {label}
      </Button>
      {error ? <FormAlert>{error}</FormAlert> : null}
    </div>
  );
}

/** The answers grouped under their sections, in questionnaire order. */
function bySection(answers: readonly DiscoveryAnswer[]): Array<[string, DiscoveryAnswer[]]> {
  const groups = new Map<string, DiscoveryAnswer[]>();
  for (const answer of answers) {
    const list = groups.get(answer.section) ?? [];
    list.push(answer);
    groups.set(answer.section, list);
  }
  return [...groups.entries()];
}

/** The client page's Discovery tab: the answers as given, and a way to replace them. */
export function DiscoveryPanel({
  client,
  readOnlyReason,
}: {
  client: ClientDto;
  readOnlyReason: string | null;
}) {
  const update = useUpdateClient(client.id);
  const toast = useToast();
  const discovery = client.discovery;
  const notes = discoveryNotes(client);

  const replace = (next: ClientDiscovery) =>
    update.mutate(
      { discovery: next },
      {
        onSuccess: () =>
          toast.success(
            t("Discovery answers saved"),
            t("{count} answers from {source}.", {
              count: next.answers.length,
              source: next.source,
            }),
          ),
      },
    );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <p className="max-w-2xl text-sm leading-relaxed text-steel">
          {discovery
            ? t(
                "{count} answers from {source}, imported {date}. Every agent reads the answered ones before it plans, writes or designs.",
                {
                  count: discovery.answers.length,
                  source: discovery.source,
                  date: formatDate(discovery.importedAt),
                },
              )
            : t(
                "No questionnaire yet. Import the discovery sheet (exported as CSV) so the agents work from the client's own answers.",
              )}
        </p>
        {readOnlyReason ? (
          <span className="text-xs text-steel">{readOnlyReason}</span>
        ) : (
          <DiscoveryFileButton
            label={discovery ? t("Replace with a new CSV") : t("Import questionnaire (CSV)")}
            disabled={update.isPending}
            onImport={(next) => replace(next)}
          />
        )}
      </div>
      {update.isError ? <FormAlert>{errorMessage(update.error)}</FormAlert> : null}
      {notes.length > 0 ? (
        <section
          aria-label={t("Not in the profile yet")}
          className="flex flex-col gap-2 rounded-xl border border-line bg-paper/[0.03] px-5 py-4"
        >
          <h3 className="text-xs font-medium tracking-wide text-steel">
            {t("Not in the profile yet")}
          </h3>
          <ul className="flex list-disc flex-col gap-1.5 ps-4 text-sm leading-relaxed text-paper/90">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {discovery
        ? bySection(discovery.answers).map(([section, answers]) => (
            <section key={section || "general"} className="flex flex-col gap-4">
              {section ? (
                <h3
                  dir="auto"
                  className="font-display text-lg font-medium text-paper text-app-start"
                >
                  {section}
                </h3>
              ) : null}
              <dl className="flex flex-col divide-y divide-line rounded-xl border border-line bg-panel/60">
                {answers.map((item, index) => (
                  <div
                    key={index}
                    className="grid grid-cols-1 gap-1 px-5 py-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-6"
                  >
                    <dt dir="auto" className="text-sm text-steel text-app-start">
                      {item.question}
                    </dt>
                    <dd
                      dir="auto"
                      className={
                        isBlankAnswer(item.answer)
                          ? "text-sm text-steel italic"
                          : "text-sm whitespace-pre-line text-paper"
                      }
                    >
                      {isBlankAnswer(item.answer) ? t("No answer") : item.answer}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))
        : null}
    </div>
  );
}
