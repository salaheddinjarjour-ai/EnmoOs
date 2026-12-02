"use client";

import { t, tMessage } from "@/i18n";
import { CreateBrandKitRequest, type BrandKitProposalDto, type ClientDto } from "@enmo/shared";
import { useState } from "react";
import { EditorSection } from "@/components/clients/EditorFrame";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Name } from "@/components/ui/Name";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { RelativeTime } from "@/components/ui/time";
import {
  useBrandKits,
  useClientSkill,
  useDismissBrandKit,
  useRequestBrandKit,
} from "@/hooks/useClientProfile";
import { errorMessage } from "@/lib/api";
import { BrandKitReview } from "./BrandKitReview";
import { STATUS_WORDS, isScanActive, proposalToReview } from "./profile-model";

/*
 * The brand kit from the client's website: ask for a scan, wait for it, then go through what it
 * found. The scan reads the page and its style sheets and the Manager writes a proposal; nothing is
 * applied to the client until a person ticks parts of it and presses Apply.
 */

export function BrandKitPanel({
  client,
  readOnlyReason,
}: {
  client: ClientDto;
  /** Why the viewer can't change this client; null if they can. */
  readOnlyReason: string | null;
}) {
  const toast = useToast();
  const kits = useBrandKits(client.id);
  const skill = useClientSkill(client.id);
  const request = useRequestBrandKit(client.id);
  const dismiss = useDismissBrandKit(client.id);
  const [url, setUrl] = useState(client.website ?? "");
  const [urlError, setUrlError] = useState<string | null>(null);

  const canWrite = readOnlyReason === null;
  const proposals = kits.data ?? [];
  const active = isScanActive(proposals);
  const review = proposalToReview(proposals);
  const earlier = proposals.filter((proposal) => proposal.id !== review?.id);

  function scan() {
    const parsed = CreateBrandKitRequest.safeParse({ url: url.trim() });
    if (!parsed.success) {
      setUrlError(t("Use the full address, starting with https://"));
      return;
    }
    setUrlError(null);
    request.mutate(parsed.data.url, {
      onSuccess: () =>
        toast.show({
          title: t("Reading the website"),
          description: t("The proposal appears here in a minute or two."),
        }),
    });
  }

  return (
    <EditorSection
      title={t("Brand kit from the website")}
      description={
        <>
          {t(
            "Reads the client’s public website and proposes a logo, colours, fonts, a voice summary and a first skill file. You choose what to keep, and nothing changes until you apply it.",
          )}
        </>
      }
    >
      {canWrite ? (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            scan();
          }}
          className="flex flex-wrap items-start gap-3"
        >
          <Input
            label={t("Website address")}
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://www.example.com"
            error={urlError}
            autoComplete="off"
            spellCheck={false}
            dir="ltr"
            inputClassName="text-app-start"
            className="min-w-64 flex-1"
          />
          <Button
            type="submit"
            variant="primary"
            className="mt-6"
            loading={request.isPending || active}
            disabled={url.trim() === ""}
          >
            {active ? t("Reading the site") : t("Read the website")}
          </Button>
        </form>
      ) : (
        <p className="text-xs font-medium text-steel">{readOnlyReason}</p>
      )}
      {request.isError ? <FormAlert>{errorMessage(request.error)}</FormAlert> : null}
      {dismiss.isError ? <FormAlert>{errorMessage(dismiss.error)}</FormAlert> : null}

      {kits.isError ? (
        <div className="flex flex-col items-start gap-4">
          <FormAlert>{errorMessage(kits.error)}</FormAlert>
          <Button onClick={() => void kits.refetch()}>{t("Try again")}</Button>
        </div>
      ) : kits.isLoading ? (
        <LoadingRegion label={t("Loading brand kit scans")}>
          <Skeleton className="h-24 w-full rounded-xl" />
        </LoadingRegion>
      ) : null}

      {active ? (
        <div
          role="status"
          className="rounded-xl border border-line bg-paper/[0.03] px-4 py-3 text-sm text-steel"
        >
          {t("Reading the site and writing a proposal. This usually takes under a minute.")}
        </div>
      ) : null}

      {review ? (
        <BrandKitReview
          key={review.id}
          proposal={review}
          client={client}
          currentSkill={skill.data?.current?.content ?? null}
          canWrite={canWrite}
        />
      ) : null}

      {earlier.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-medium tracking-wide text-steel">{t("Earlier scans")}</h3>
          <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
            {earlier.map((proposal) => (
              <EarlierScan
                key={proposal.id}
                proposal={proposal}
                canSetAside={
                  canWrite && (proposal.status === "FAILED" || proposal.status === "READY")
                }
                setAside={() =>
                  dismiss.mutate(proposal.id, {
                    onSuccess: () => toast.success(t("Proposal set aside")),
                  })
                }
                busy={dismiss.isPending}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </EditorSection>
  );
}

function EarlierScan({
  proposal,
  canSetAside,
  setAside,
  busy,
}: {
  proposal: BrandKitProposalDto;
  canSetAside: boolean;
  setAside: () => void;
  busy: boolean;
}) {
  const words = STATUS_WORDS[proposal.status];
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={words.tone}>{words.label}</Badge>
          <span dir="ltr" className="truncate text-sm text-paper text-app-start">
            {proposal.url}
          </span>
        </div>
        <p className="text-xs text-steel">
          {proposal.createdBy ? (
            <>
              <Name>{proposal.createdBy.name}</Name> ·{" "}
            </>
          ) : null}
          <RelativeTime iso={proposal.createdAt} />
          {proposal.error ? ` · ${tMessage(proposal.error)}` : ""}
        </p>
      </div>
      {canSetAside ? (
        <Button size="sm" variant="ghost" onClick={setAside} disabled={busy}>
          {t("Set aside")}
        </Button>
      ) : null}
    </li>
  );
}
