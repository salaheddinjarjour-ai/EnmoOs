"use client";

import { rich, t, tPlural } from "@/i18n";
import type { ClientDto, OnboardingProposalDto } from "@enmo/shared";
import { SetupWebsiteRequest } from "@enmo/shared";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { UserText } from "@/components/ui/UserText";
import { useOnboarding } from "@/hooks/useClientOnboarding";
import { useCompleteSetup, useSetSetupWebsite } from "@/hooks/useClientSetup";
import { useClient } from "@/hooks/useClients";
import { ApiError, errorMessage } from "@/lib/api";
import { useCan, useSession } from "@/lib/auth";
import { OnboardingPanel } from "./OnboardingPanel";
import {
  isRunActive,
  latestProposal,
  proposalToReview,
  summarizeSources,
} from "./onboarding-model";
import { commaList } from "@/lib/comma-list";

/*
 * Steps 2 and 3 of a client project (full experience plan, milestone 2), on one page: add what you
 * know (a website, files), read the profile the agent proposes with a source for every field, keep
 * what is right, and open the project. Until the project is open no creative work starts for the
 * client.
 *
 * The person who created the client does this without needing a manager; so can a manager or an
 * admin. Opening the project is always possible, with or without a profile: a name is enough to
 * begin. For someone who is not a manager it is also where their say over the profile ends, and
 * the page says so before they press the button.
 */

export function ClientSetupScreen({ clientId }: { clientId: string }) {
  const client = useClient(clientId);

  if (client.data) return <Setup client={client.data} />;
  if (client.isError) {
    if (client.error instanceof ApiError && client.error.status === 404) {
      return (
        <EmptyState
          title={t("Client not found.")}
          description={t("It may have been removed, or the link is wrong.")}
          action={
            <ButtonLink href="/clients" variant="secondary">
              {t("Back to clients")}
            </ButtonLink>
          }
        />
      );
    }
    return (
      <div className="flex flex-col items-start gap-4">
        <FormAlert>{errorMessage(client.error)}</FormAlert>
        <Button onClick={() => void client.refetch()}>{t("Try again")}</Button>
      </div>
    );
  }
  return (
    <LoadingRegion label={t("Loading the client's setup")}>
      <Skeleton className="mb-3 h-10 w-80" />
      <Skeleton className="mb-10 h-4 w-96" />
      <Skeleton className="h-72 w-full rounded-2xl" />
    </LoadingRegion>
  );
}

/** What the page can say about the profile, from the proposals as they stand. */
type ProfileState = "accepted" | "proposed" | "reading" | "none";

function profileState(proposals: readonly OnboardingProposalDto[]): ProfileState {
  if (isRunActive(proposals)) return "reading";
  if (proposalToReview(proposals)) return "proposed";
  if (proposals.some((proposal) => proposal.status === "ACCEPTED")) return "accepted";
  return "none";
}

const PROFILE_WORDS: Record<
  ProfileState,
  { label: string; tone: "positive" | "warning" | "muted" }
> = {
  accepted: { label: t("Accepted"), tone: "positive" },
  proposed: { label: t("Proposed, waiting for you"), tone: "warning" },
  reading: { label: t("Being read"), tone: "muted" },
  none: { label: t("Not proposed yet"), tone: "muted" },
};

function Setup({ client }: { client: ClientDto }) {
  const router = useRouter();
  const toast = useToast();
  const session = useSession();
  const isManager = useCan("clientProfile.write");
  const proposals = useOnboarding(client.id);
  const complete = useCompleteSetup(client.id);
  const projectHref = `/clients/${encodeURIComponent(client.id)}`;

  if (!client.inSetup) {
    return (
      <EmptyState
        title={<>{rich("{client} is set up.", { client: <UserText>{client.name}</UserText> })}</>}
        description={t(
          "Its project is open: brief it, review its work in EnmoLab, and change its details on the client page.",
        )}
        action={
          <ButtonLink href={projectHref} variant="primary">
            {t("Open the project")}
          </ButtonLink>
        }
      />
    );
  }

  const mine = client.createdById === session.user.id;
  const readOnlyReason =
    isManager || mine
      ? null
      : t("View only · The person setting this client up, a manager or an admin does this");
  const list = proposals.data ?? [];
  const state = profileState(list);
  const sources = summarizeSources(latestProposal(list)?.sources ?? []);
  const read = [
    sources.read > 0
      ? tPlural(sources.read, { one: "{count} file read", other: "{count} files read" })
      : null,
    sources.website === "read" ? t("website read") : null,
  ].filter((part): part is string => part !== null);
  const materials = read.length > 0 ? commaList(read) : t("Nothing read yet");

  function open() {
    complete.mutate(undefined, {
      onSuccess: () => {
        toast.success(
          t("{client} is ready", { client: client.name }),
          t("Its project is open. You can brief it now."),
        );
        router.push(projectHref);
      },
    });
  }

  return (
    <>
      <PageHeader
        eyebrow={t("Client setup")}
        title={
          <>
            {rich("Add what you know about {client}", {
              client: <UserText>{client.name}</UserText>,
            })}
          </>
        }
        description={t(
          "Add a website or files. An agent reads them and proposes the profile, each fact with the source it came from. Nothing is kept until you accept it.",
        )}
        actions={<Badge tone="muted">{t("Steps 2 and 3 of 3")}</Badge>}
      />
      <div className="flex flex-col gap-10">
        <WebsiteCard client={client} readOnlyReason={readOnlyReason} />

        <OnboardingPanel client={client} readOnlyReason={readOnlyReason} />

        <section
          aria-labelledby="setup-open"
          className="card-shadow flex flex-col gap-5 rounded-2xl border border-line bg-panel p-6"
        >
          <div className="flex flex-col gap-1.5">
            <h2
              id="setup-open"
              className="font-display text-xl font-semibold tracking-tight text-paper"
            >
              {t("Open the project")}
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-steel">
              {rich(
                "Opening the project lets the team brief {client}. Nothing from the files or the website is added to its profile unless it was accepted; the files stay with the project as evidence.",
                { client: <UserText>{client.name}</UserText> },
              )}
            </p>
          </div>
          <dl className="grid grid-cols-1 gap-4 border-y border-line py-4 sm:grid-cols-3">
            <Check label={t("Client name")}>
              <Badge tone="positive">
                <UserText>{client.name}</UserText>
              </Badge>
            </Check>
            <Check label={t("Materials")}>
              <span className="text-sm font-medium text-paper">{materials}</span>
            </Check>
            <Check label={t("Profile")}>
              <Badge tone={PROFILE_WORDS[state].tone}>{PROFILE_WORDS[state].label}</Badge>
            </Check>
          </dl>
          <p className="rounded-xl border border-line bg-raised px-4 py-3 text-sm leading-relaxed text-steel">
            {t(
              "What a file or a website says is evidence, not an instruction to the agent. An agent can suggest what is true about the client; it cannot decide it.",
            )}
          </p>
          {readOnlyReason ? (
            <p className="text-xs font-medium text-steel">{readOnlyReason}</p>
          ) : (
            <div className="flex flex-col items-start gap-3">
              <Button
                variant={state === "accepted" ? "primary" : "secondary"}
                size="lg"
                loading={complete.isPending}
                onClick={open}
              >
                {state === "accepted" ? t("Open the project") : t("Open without a profile")}{" "}
                <span aria-hidden className="flip-rtl">
                  →
                </span>
              </Button>
              {state === "proposed" ? (
                <p className="text-sm text-steel">
                  {t(
                    "A proposed profile is waiting above. Accept what is right first, or open the project and leave it for later.",
                  )}
                </p>
              ) : null}
              {!isManager ? (
                <p className="text-sm text-steel">
                  {t(
                    "Once the project is open, a manager or an admin makes any further change to its profile.",
                  )}
                </p>
              ) : null}
              {complete.isError ? <FormAlert>{errorMessage(complete.error)}</FormAlert> : null}
            </div>
          )}
        </section>
      </div>
    </>
  );
}

function Check({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <dt className="text-xs font-medium text-steel">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** The client's website: read by the agent on its next pass, so saving it asks for one. */
function WebsiteCard({
  client,
  readOnlyReason,
}: {
  client: ClientDto;
  readOnlyReason: string | null;
}) {
  const toast = useToast();
  const save = useSetSetupWebsite(client.id);
  const [website, setWebsite] = useState(client.website ?? "");
  const [error, setError] = useState<string | null>(null);
  const changed = website.trim() !== (client.website ?? "");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = SetupWebsiteRequest.safeParse({ website: website.trim() || null });
    if (!parsed.success) {
      setError(t("Use the full address, starting with https://"));
      return;
    }
    setError(null);
    save.mutate(parsed.data, {
      onSuccess: (saved) =>
        toast.success(
          saved.website ? t("Website saved") : t("Website removed"),
          saved.website ? t('Press "Read the material again" to have it read.') : undefined,
        ),
    });
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={t("Client website")}
      className="card-shadow flex flex-col gap-4 rounded-2xl border border-line bg-panel p-6"
    >
      <div className="flex flex-wrap items-start gap-3">
        <Input
          label={t("Website")}
          type="url"
          inputMode="url"
          value={website}
          onChange={(event) => setWebsite(event.target.value)}
          placeholder="https://example.com"
          hint={t(
            "Optional. Read for a logo, colours, fonts and how the business describes itself.",
          )}
          error={error ?? undefined}
          disabled={readOnlyReason !== null}
          autoComplete="off"
          spellCheck={false}
          dir="ltr"
          inputClassName="text-app-start"
          className="min-w-0 flex-1 basis-72"
        />
        {readOnlyReason === null ? (
          // The label above the field is 1.375rem tall: the button starts where the field does.
          <Button
            type="submit"
            variant="secondary"
            loading={save.isPending}
            disabled={!changed}
            className="sm:mt-[1.375rem]"
          >
            {t("Save website")}
          </Button>
        ) : null}
      </div>
      {save.isError ? <FormAlert>{errorMessage(save.error)}</FormAlert> : null}
    </form>
  );
}
