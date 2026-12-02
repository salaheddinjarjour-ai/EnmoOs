"use client";

import { rich, t } from "@/i18n";
import { CreateClientRequest } from "@enmo/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { initials } from "@/components/shell/UserMenu";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { useMarkWelcomed } from "@/hooks/useClientSetup";
import { useClients, useCreateClient } from "@/hooks/useClients";
import { errorMessage, fieldErrors } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { afterWelcomePath, setupPath } from "@/lib/welcome";
import { nameClash } from "./client-name";

/*
 * Step 1 of a client project (full experience plan, milestone 2): a name, and nothing else is
 * required. It is the first sign-in prompt (`welcome`, at /welcome) and the "create a client"
 * page (/clients/new); every signed-in member can use it. Creating the client opens its setup:
 * add what you know, review the proposed profile, open the project.
 *
 * On the first sign-in there are two more ways on: open a project that already exists, or not
 * now. Each of them, like creating a client, records that the prompt was handled.
 */

const EXISTING_SHOWN = 6;

export function NewClientScreen({ welcome }: { welcome: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const session = useSession();
  const create = useCreateClient();
  const markWelcomed = useMarkWelcomed();
  // Archived ones too: a name that belongs to an archived client is still a second look.
  const roster = useClients({ includeArchived: true });
  const [name, setName] = useState("");
  const [website, setWebsite] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [welcomeError, setWelcomeError] = useState<string | null>(null);

  const active = (roster.data ?? []).filter((client) => client.archivedAt === null);
  const first = roster.data !== undefined && active.length === 0;
  const clash = nameClash(name, roster.data ?? []);
  const busy = create.isPending || markWelcomed.isPending;

  /**
   * The prompt is owed once; whichever way the person goes on settles it. False when that could
   * not be recorded: leaving then would only bring the prompt back, so the page says so instead.
   */
  async function settleWelcome(): Promise<boolean> {
    if (!session.welcome) return true;
    setWelcomeError(null);
    try {
      await markWelcomed.mutateAsync();
      return true;
    } catch (error) {
      setWelcomeError(errorMessage(error));
      return false;
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = { name, website: website.trim() || null, guidedSetup: true };
    const parsed = CreateClientRequest.safeParse(input);
    if (!parsed.success) {
      const issues = fieldErrors(parsed.error);
      setErrors({
        ...(issues.name && { name: t("Give the client a name") }),
        ...(issues.website && { website: t("Use the full address, starting with https://") }),
      });
      return;
    }
    setErrors({});
    create.mutate(input, {
      onSuccess: (client) => {
        // The client's setup is part of the prompt's own path, so it opens either way; if the
        // prompt could not be recorded as handled it is simply asked again afterwards.
        void settleWelcome().then(() => router.push(setupPath(client.id)));
      },
      onError: (error) => setErrors(fieldErrors(error)),
    });
  }

  function leave(path: string) {
    void settleWelcome().then((settled) => {
      if (settled) router.push(path);
    });
  }

  return (
    <>
      <PageHeader
        eyebrow={welcome ? t("Welcome to ENMO OS") : t("Clients")}
        title={first ? t("Create your first client project") : t("Create a client project")}
        description={t(
          "Give the client a name to start. You can add what you know about it next, or later.",
        )}
        actions={<Badge tone="muted">{t("Step 1 of 3")}</Badge>}
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <form
          onSubmit={submit}
          noValidate
          aria-label={t("New client project")}
          className="card-shadow flex flex-col gap-6 rounded-2xl border border-line bg-panel p-6"
        >
          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-semibold tracking-[0.12em] text-steel uppercase">
              {t("Required")}
            </p>
            <h2 className="font-display text-xl font-semibold tracking-tight text-paper">
              {t("Who is this work for?")}
            </h2>
          </div>
          <Input
            label={t("Client name")}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
            maxLength={120}
            placeholder={t("Test Cafe")}
            hint={
              clash ? (
                <span role="status" className="text-amber-200">
                  {clash}
                </span>
              ) : (
                t(
                  "This name creates the project and appears in Brief, EnmoLab, Calendar and Results.",
                )
              )
            }
            error={errors.name}
            required
          />
          <Input
            label={t("Website")}
            type="url"
            inputMode="url"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
            placeholder="https://example.com"
            hint={t("Optional. It is read for the profile you review in step 3.")}
            error={errors.website}
            autoComplete="off"
            spellCheck={false}
            dir="ltr"
            inputClassName="text-app-start"
          />
          {create.isError && Object.keys(fieldErrors(create.error)).length === 0 ? (
            <FormAlert>{errorMessage(create.error)}</FormAlert>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-steel">
              {t("The website can be added or changed on the next step.")}
            </p>
            <Button type="submit" variant="primary" size="lg" loading={busy}>
              {t("Create client & continue")}{" "}
              <span aria-hidden className="flip-rtl">
                →
              </span>
            </Button>
          </div>
        </form>

        <aside
          aria-label={t("What happens next")}
          className="flex flex-col gap-4 rounded-2xl border border-line bg-raised p-6"
        >
          <h2 className="font-display text-lg font-semibold tracking-tight text-paper">
            {t("What happens next")}
          </h2>
          <ol className="flex flex-col gap-4">
            <Step n={1} title={t("Create the project")} now>
              {t("Name the client.")}
            </Step>
            <Step n={2} title={t("Add materials")}>
              {t("Files, a website, a brand guide, photos or a recording.")}
            </Step>
            <Step n={3} title={t("Review the profile")}>
              {t(
                "An agent proposes facts, each with the source it came from. You decide what is kept.",
              )}
            </Step>
          </ol>
        </aside>
      </div>

      {welcome ? (
        <section
          aria-labelledby="welcome-other-ways"
          className="mt-8 flex flex-col gap-4 rounded-2xl border border-line px-6 py-5"
        >
          <h2
            id="welcome-other-ways"
            className="font-display text-base font-semibold tracking-tight text-paper"
          >
            {active.length > 0
              ? t("Or open an existing project")
              : t("Not creating a client today?")}
          </h2>
          {active.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {active.slice(0, EXISTING_SHOWN).map((client) => (
                <li key={client.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => leave(`/clients/${encodeURIComponent(client.id)}`)}
                    className="flex min-h-11 items-center gap-2.5 rounded-xl border border-line bg-panel py-1.5 pe-4 ps-2 text-sm font-medium text-paper transition-colors hover:border-line-strong hover:bg-raised"
                  >
                    <span
                      aria-hidden
                      className="grid size-8 place-items-center rounded-full bg-enmo-soft text-xs font-semibold text-enmo"
                    >
                      {initials(client.name) || "·"}
                    </span>
                    <span dir="auto">{client.name}</span>
                  </button>
                </li>
              ))}
              {active.length > EXISTING_SHOWN ? (
                <li>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => leave("/clients")}
                    className="flex min-h-11 items-center rounded-xl border border-line px-4 text-sm font-medium text-steel hover:text-paper"
                  >
                    {rich("All {count} clients", { count: active.length })}
                  </button>
                </li>
              ) : null}
            </ul>
          ) : null}
          {welcomeError ? (
            <FormAlert>
              {rich(
                "That could not be saved, so this page would only come back. Try again in a moment. ({error})",
                { error: welcomeError },
              )}
            </FormAlert>
          ) : null}
          <div>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => leave(afterWelcomePath(params.get("next"), window.location.origin))}
            >
              {t("Not now")}
            </Button>
          </div>
        </section>
      ) : (
        <p className="mt-6 text-sm text-steel">
          <Link href="/clients" className="underline underline-offset-4 hover:text-paper">
            {t("Back to clients")}
          </Link>
        </p>
      )}
    </>
  );
}

function Step({
  n,
  title,
  now = false,
  children,
}: {
  n: number;
  title: string;
  now?: boolean;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3.5">
      <span
        aria-hidden
        className="grid size-7 flex-none place-items-center rounded-full bg-enmo-soft text-xs font-semibold tabular-nums text-enmo"
      >
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-paper">
          {title}
          {now ? <Badge tone="positive">{t("Now")}</Badge> : null}
        </p>
        <p className="text-sm leading-relaxed text-steel">{children}</p>
      </div>
    </li>
  );
}
