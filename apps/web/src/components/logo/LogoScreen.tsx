"use client";

import { LOGO_LIMITS, type LogoIdeaDto, type LogoSetDto } from "@enmo/shared";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { RelativeTime } from "@/components/ui/time";
import { useLogoSets, useMakeLogos } from "@/hooks/useLogos";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";

/*
 * Logo ideas: type a name, press the button, get three concept logos. Nothing here needs a client,
 * a plan or an approval, because a concept goes nowhere. On a test server the images are stand-ins,
 * and the screen says so and offers no download. The newest set is shown big, the rest below.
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

function IdeaCard({ idea, set, index }: { idea: LogoIdeaDto; set: LogoSetDto; index: number }) {
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-panel p-3">
      <div className="relative aspect-square overflow-hidden rounded-xl bg-raised">
        {idea.state === "ready" && idea.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={idea.url}
            alt={`Logo idea ${index + 1} for ${set.businessName}: ${idea.concept}`}
            className="size-full object-contain"
          />
        ) : idea.state === "making" ? (
          <Skeleton className="size-full rounded-none" />
        ) : (
          <div className="flex size-full items-center justify-center p-4 text-center text-sm text-steel">
            {idea.error}
          </div>
        )}
        {idea.state === "ready" && idea.standIn ? (
          <span className="absolute top-2 left-2 rounded-full bg-void/80 px-2.5 py-1 text-xs font-medium text-paper">
            Stand-in, not a logo
          </span>
        ) : null}
      </div>
      <p className="text-sm leading-relaxed text-paper/90">{idea.concept}</p>
      {idea.state === "ready" && idea.url && !idea.standIn ? (
        <Button
          size="sm"
          className="w-fit"
          onClick={() => void downloadLogo(idea.url!, fileName(set.businessName, index))}
        >
          Download
        </Button>
      ) : null}
    </li>
  );
}

function SetView({
  set,
  onAgain,
  pending,
  canMake,
}: {
  set: LogoSetDto;
  onAgain: () => void;
  pending: boolean;
  canMake: boolean;
}) {
  const standIn = set.ideas.some((idea) => idea.standIn);
  const ready = set.ideas.some((idea) => idea.state === "ready" && !idea.standIn);
  const failed = set.error !== null || set.ideas.some((idea) => idea.state === "failed");
  return (
    <section aria-label={`Logo ideas for ${set.businessName}`} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 dir="auto" className="min-w-0 text-lg font-medium break-words text-paper">
          {set.businessName}
        </h2>
        <span className="text-xs text-steel">
          <RelativeTime iso={set.createdAt} />
        </span>
      </div>
      {set.making ? (
        <p role="status" className="text-sm text-paper/90">
          Making your logos… This takes a minute or two. You can leave this page and come back.
        </p>
      ) : null}
      {standIn ? (
        <p className="rounded-xl border border-line px-4 py-3 text-sm text-paper/90">
          This server can&apos;t draw real logos yet, so these are stand-ins that show the steps.
          They aren&apos;t logos and can&apos;t be downloaded.
        </p>
      ) : null}
      {set.error ? <FormAlert>{set.error}</FormAlert> : null}
      {set.ideas.length > 0 ? (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {set.ideas.map((idea, index) => (
            <IdeaCard key={idea.id} idea={idea} set={set} index={index} />
          ))}
        </ul>
      ) : set.making ? (
        <LoadingRegion label="Making your logos">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((slot) => (
              <Skeleton key={slot} className="aspect-square w-full rounded-2xl" />
            ))}
          </div>
        </LoadingRegion>
      ) : null}
      {ready ? (
        <p className="text-xs text-steel">
          Check the spelling before you use one: AI can get letters wrong.
        </p>
      ) : null}
      {!set.making && canMake ? (
        <Button className="w-fit" onClick={onAgain} disabled={pending}>
          {failed ? "Try again" : "Make 3 more"}
        </Button>
      ) : null}
    </section>
  );
}

export function LogoScreen() {
  const params = useSearchParams();
  const canMake = useCan("campaigns.create");
  const sets = useLogoSets();
  const make = useMakeLogos();
  const [name, setName] = useState(params.get("name") ?? "");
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
    <div className="flex flex-col gap-10">
      <PageHeader
        title="Logo ideas"
        description="Type a business name and get three logo ideas. The business doesn't need to be a client yet."
      />
      {canMake ? (
        <form onSubmit={submit} noValidate className="flex max-w-xl flex-col gap-4">
          <Input
            label="Business name"
            value={name}
            maxLength={LOGO_LIMITS.businessNameMaxChars}
            onChange={(event) => setName(event.target.value)}
            error={blank ? "Type the business name" : null}
            autoFocus={name.length === 0}
          />
          <Input
            label="What does the business do? (optional)"
            value={about}
            maxLength={LOGO_LIMITS.aboutMaxChars}
            onChange={(event) => setAbout(event.target.value)}
          />
          <Input
            label="What style do you like? (optional)"
            placeholder="For example: simple and green"
            value={style}
            maxLength={LOGO_LIMITS.styleMaxChars}
            onChange={(event) => setStyle(event.target.value)}
          />
          {make.isError ? <FormAlert>{errorMessage(make.error)}</FormAlert> : null}
          {make.data?.notice ? (
            <p role="status" className="text-sm text-paper/90">
              {make.data.notice}
            </p>
          ) : null}
          <Button type="submit" variant="primary" className="w-fit" disabled={make.isPending}>
            Make logo ideas
          </Button>
        </form>
      ) : null}

      <div ref={results} className="flex scroll-mt-[calc(var(--shell-top)+2rem)] flex-col gap-10">
        {sets.isPending ? (
          <LoadingRegion label="Loading your logo ideas">
            <Skeleton className="h-64 w-full rounded-2xl" />
          </LoadingRegion>
        ) : sets.isError ? (
          <FormAlert>{errorMessage(sets.error)}</FormAlert>
        ) : newest ? (
          <SetView
            set={newest}
            onAgain={() => again(newest)}
            pending={make.isPending}
            canMake={canMake}
          />
        ) : null}
        {earlier.length > 0 ? (
          <div className="flex flex-col gap-8 border-t border-line pt-8">
            <h2 className="text-sm font-medium text-steel">Earlier logo ideas</h2>
            {earlier.map((set) => (
              <SetView
                key={set.id}
                set={set}
                onAgain={() => again(set)}
                pending={make.isPending}
                canMake={canMake}
              />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
