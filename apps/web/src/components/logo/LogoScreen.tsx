"use client";

import { rich, t, tMessage } from "@/i18n";
import { LOGO_LIMITS, type ClientDto, type LogoIdeaDto, type LogoSetDto } from "@enmo/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { RelativeTime } from "@/components/ui/time";
import { useClients } from "@/hooks/useClients";
import { useLogoSets, useMakeLogos } from "@/hooks/useLogos";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { clientIdFromParams, withoutClient } from "@/lib/client-param";
import { useStaleClient } from "@/lib/current-client";
import {
  directionLabel,
  directionsHeading,
  LOGO_RIGHTS_NOTE,
  logoBriefHref,
  madeForClient,
  startingName,
} from "./logo-model";

/*
 * Logo ideas (full experience plan, milestone 8): a business name becomes three logo directions.
 * Nothing here needs a client, a plan or an approval, because a concept goes nowhere; with a client
 * in the client bar the form starts with its name, and each direction can be taken further in that
 * client's Brief as a filled-in request (never sent by itself). On a test server the images are
 * stand-ins, and the screen says so and offers no download. The newest set is shown big, the rest
 * below. Refining a mark in place is not built: the API makes sets, it doesn't edit them.
 */

function fileName(businessName: string, index: number): string {
  const slug = businessName
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "logo"}-idea-${index + 1}`;
}

/** Saves the file; when the file host won't let the page read it, opens it instead. */
async function downloadLogo(url: string, name: string): Promise<void> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    const blob = await response.blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    URL.revokeObjectURL(link.href);
  } catch {
    window.open(url, "_blank", "noopener");
  }
}

function IdeaCard({
  idea,
  set,
  index,
  client,
}: {
  idea: LogoIdeaDto;
  set: LogoSetDto;
  index: number;
  /**
   * The client in the client bar, whose Brief a direction can be taken to: only from a set made
   * for that client, and only by someone who can start a brief.
   */
  client: ClientDto | null;
}) {
  const label = directionLabel(index);
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-panel p-3">
      <div className="relative aspect-square overflow-hidden rounded-xl bg-raised">
        {idea.state === "ready" && idea.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={idea.url}
            alt={t("Logo idea {number} for {businessName}: {concept}", {
              number: index + 1,
              businessName: set.businessName,
              concept: idea.concept,
            })}
            className="size-full object-contain"
          />
        ) : idea.state === "making" ? (
          <Skeleton className="size-full rounded-none" />
        ) : (
          <div className="flex size-full items-center justify-center p-4 text-center text-sm text-steel">
            {idea.error === null ? null : tMessage(idea.error)}
          </div>
        )}
        {idea.state === "ready" && idea.standIn ? (
          <span className="absolute top-2 start-2 rounded-full bg-void/80 px-2.5 py-1 text-xs font-medium text-paper">
            {t("Stand-in, not a logo")}
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-xs font-medium text-steel">{label}</span>
        <p dir="auto" className="text-sm leading-relaxed break-words text-paper/90">
          {idea.concept}
        </p>
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-2">
        {idea.state === "ready" && idea.url && !idea.standIn ? (
          <Button
            size="sm"
            onClick={() => void downloadLogo(idea.url!, fileName(set.businessName, index))}
          >
            {t("Download")}
          </Button>
        ) : null}
        {client && idea.state !== "making" && idea.concept.trim() ? (
          <ButtonLink
            href={logoBriefHref(client.id, set.businessName, idea.concept, index)}
            size="sm"
            aria-label={t(
              "Take it further in Brief: direction {number} for {businessName}, in {client}'s Brief",
              { number: index + 1, businessName: set.businessName, client: client.name },
            )}
          >
            {t("Take it further in Brief")}
          </ButtonLink>
        ) : null}
      </div>
    </li>
  );
}

function SetView({
  set,
  client,
  onAgain,
  pending,
  canMake,
}: {
  set: LogoSetDto;
  client: ClientDto | null;
  onAgain: () => void;
  pending: boolean;
  canMake: boolean;
}) {
  // Its directions go to the chosen client's Brief only when the set was made for that client.
  const briefClient =
    canMake && client && madeForClient(set.businessName, client.name) ? client : null;
  const standIn = set.ideas.some((idea) => idea.standIn);
  const ready = set.ideas.some((idea) => idea.state === "ready" && !idea.standIn);
  const failed = set.error !== null || set.ideas.some((idea) => idea.state === "failed");
  return (
    <section
      aria-label={t("Logo ideas for {businessName}", { businessName: set.businessName })}
      className="flex flex-col gap-4 rounded-2xl border border-line bg-panel/40 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2
          dir="auto"
          className="min-w-0 font-display text-lg font-semibold tracking-tight break-words text-paper"
        >
          {set.businessName}
        </h2>
        <span className="text-xs text-steel">
          <RelativeTime iso={set.createdAt} />
        </span>
      </div>
      {set.making ? (
        <p role="status" className="text-sm text-paper/90">
          {t(
            "Making your logos… This takes a minute or two. You can leave this page and come back.",
          )}
        </p>
      ) : null}
      {standIn ? (
        <p className="rounded-xl border border-line px-4 py-3 text-sm text-paper/90">
          {t(
            "This server can't draw real logos yet, so these are stand-ins that show the steps. They aren't logos and can't be downloaded.",
          )}
        </p>
      ) : null}
      {set.error ? <FormAlert>{tMessage(set.error)}</FormAlert> : null}
      {set.ideas.length > 0 ? (
        <>
          <h3 className="text-sm font-medium text-paper">{directionsHeading(set.ideas.length)}</h3>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {set.ideas.map((idea, index) => (
              <IdeaCard key={idea.id} idea={idea} set={set} index={index} client={briefClient} />
            ))}
          </ul>
          <p className="rounded-xl border border-amber-400/20 bg-amber-400/10 px-3 py-2.5 text-xs leading-relaxed text-amber-200">
            {LOGO_RIGHTS_NOTE}
          </p>
        </>
      ) : set.making ? (
        <LoadingRegion label={t("Making your logos")}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((slot) => (
              <Skeleton key={slot} className="aspect-square w-full rounded-2xl" />
            ))}
          </div>
        </LoadingRegion>
      ) : null}
      {ready ? (
        <p className="text-xs text-steel">
          {t("Check the spelling before you use one: AI can get letters wrong.")}
        </p>
      ) : null}
      {!set.making && canMake ? (
        <Button className="w-fit" onClick={onAgain} disabled={pending}>
          {failed ? t("Try again") : t("Make 3 more")}
        </Button>
      ) : null}
    </section>
  );
}

export function LogoScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const canMake = useCan("campaigns.create");
  const clients = useClients();
  const sets = useLogoSets();
  const make = useMakeLogos();

  const requested = clientIdFromParams(params);
  // A client archived or gone since the link was made: the address lets go of it.
  const staleClient = useStaleClient(requested);
  useEffect(() => {
    if (staleClient) {
      router.replace(`${pathname}${withoutClient(params.toString())}`, { scroll: false });
    }
  }, [staleClient, params, pathname, router]);
  const client = (clients.data ?? []).find((item) => item.id === requested) ?? null;

  // The name follows the client in the bar until the person types one; any name still works.
  const [typedName, setTypedName] = useState<string | null>(null);
  const name = startingName(typedName, params.get("name"), client?.name ?? null);
  const [about, setAbout] = useState(params.get("text") ?? "");
  const [style, setStyle] = useState("");
  const [touched, setTouched] = useState(false);
  const results = useRef<HTMLDivElement>(null);
  const trimmed = name.trim();
  const blank = touched && trimmed.length === 0;
  const [newest, ...earlier] = sets.data ?? [];

  // A new set appears at the top of the results: bring it into view.
  const newestId = newest?.id;
  const madeHere = useRef(false);
  useEffect(() => {
    if (madeHere.current && newestId) {
      madeHere.current = false;
      results.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
    }
  }, [newestId]);

  function again(set: LogoSetDto) {
    madeHere.current = true;
    make.mutate({ businessName: set.businessName, about: set.about, style: set.style });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (trimmed.length === 0) return;
    madeHere.current = true;
    make.mutate({ businessName: trimmed, about: about.trim(), style: style.trim() });
  }

  return (
    <>
      <PageHeader
        hidden={client === null}
        eyebrow={
          client ? (
            <span>
              {rich("{client} / Brief", { client: <span dir="auto">{client.name}</span> })}
            </span>
          ) : undefined
        }
        title={t("Logo ideas")}
        description={t(
          "Three logo directions from a business name, as a starting point. The business doesn't need to be a client yet.",
        )}
      />
      <div className="flex flex-col gap-8">
        {canMake ? (
          <section
            aria-labelledby="logo-form"
            className="max-w-2xl rounded-2xl border border-line bg-panel/40 p-4 sm:p-5"
          >
            <h2
              id="logo-form"
              className="font-display text-lg font-semibold tracking-tight text-paper"
            >
              {t("Describe the business")}
            </h2>
            <p className="mt-1 mb-4 text-sm leading-relaxed text-steel">
              {client ? (
                <>
                  {rich("Filled in from {client}. Any business name works.", {
                    client: <span dir="auto">{client.name}</span>,
                  })}
                </>
              ) : (
                t(
                  "Any business name works. Choose a client in the bar above to start from its name.",
                )
              )}
            </p>
            <form onSubmit={submit} noValidate className="flex flex-col gap-4">
              <Input
                label={t("Business name")}
                dir="auto"
                value={name}
                maxLength={LOGO_LIMITS.businessNameMaxChars}
                onChange={(event) => setTypedName(event.target.value)}
                error={blank ? t("Type the business name") : null}
                autoFocus={name.length === 0}
              />
              <Input
                label={t("What does the business do? (optional)")}
                dir="auto"
                value={about}
                maxLength={LOGO_LIMITS.aboutMaxChars}
                onChange={(event) => setAbout(event.target.value)}
              />
              <Input
                label={t("What style do you like? (optional)")}
                dir="auto"
                placeholder={t("For example: simple and green")}
                value={style}
                maxLength={LOGO_LIMITS.styleMaxChars}
                onChange={(event) => setStyle(event.target.value)}
              />
              {make.isError ? <FormAlert>{errorMessage(make.error)}</FormAlert> : null}
              {make.data?.notice ? (
                <p role="status" className="text-sm text-paper/90">
                  {tMessage(make.data.notice)}
                </p>
              ) : null}
              <Button type="submit" variant="primary" className="w-fit" disabled={make.isPending}>
                {t("Make logo ideas")}
              </Button>
            </form>
          </section>
        ) : null}

        <div ref={results} className="flex scroll-mt-[calc(var(--shell-top)+2rem)] flex-col gap-8">
          {sets.isPending ? (
            <LoadingRegion label={t("Loading your logo ideas")}>
              <Skeleton className="h-64 w-full rounded-2xl" />
            </LoadingRegion>
          ) : sets.isError ? (
            <div className="flex flex-col items-start gap-4">
              <FormAlert>{errorMessage(sets.error)}</FormAlert>
              <Button onClick={() => void sets.refetch()}>{t("Try again")}</Button>
            </div>
          ) : newest ? (
            <SetView
              set={newest}
              client={client}
              onAgain={() => again(newest)}
              pending={make.isPending}
              canMake={canMake}
            />
          ) : (
            <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm leading-relaxed text-steel">
              {canMake
                ? t("No logo ideas yet. Describe a business above to get three directions.")
                : t("No logo ideas yet.")}
            </p>
          )}
          {earlier.length > 0 ? (
            <div className="flex flex-col gap-6 border-t border-line pt-8">
              <h2 className="text-sm font-medium text-steel">{t("Earlier logo ideas")}</h2>
              {earlier.map((set) => (
                <SetView
                  key={set.id}
                  set={set}
                  client={client}
                  onAgain={() => again(set)}
                  pending={make.isPending}
                  canMake={canMake}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
