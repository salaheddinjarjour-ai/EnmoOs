"use client";

import type { PostDto } from "@enmo/shared";
import Link from "next/link";
import { useMemo, useState } from "react";
import { agentsCanRevise } from "@/components/clips/clip-post-model";
import {
  DELIVERABLE_KIND,
  deliverableStatus,
  type DeliverableTone,
} from "@/components/lab/lab-model";
import { CopyEditor } from "@/components/post/CopyEditor";
import { PlatformChips } from "@/components/post/PlatformChips";
import { canEditPost, PostActions } from "@/components/post/PostActions";
import { ButtonLink } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { useCampaign, useCampaignTasks } from "@/hooks/useCampaigns";
import { useClient } from "@/hooks/useClients";
import { usePost } from "@/hooks/usePosts";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { withClient } from "@/lib/client-param";
import { useRealtimeThread } from "@/lib/realtime";
import { ChangesPanel } from "./ChangesPanel";
import { DownloadMenu } from "./DownloadMenu";
import { ShotPanel } from "./ShotPanel";
import { StudioCanvas } from "./StudioCanvas";
import {
  modeNotice,
  placeKey,
  placeLabel,
  placesOf,
  studioMode,
  versionLog,
  type PinnedNote,
  type StudioPlace,
} from "./studio-model";
import { VersionsPanel } from "./VersionsPanel";

/*
 * The Studio (docs/LAB_STUDIO_PLAN.md): one deliverable, open. The canvas on the left shows it as
 * each platform gets it (a reel plays); the places under the canvas (scenes, slides, the image,
 * the caption) are what notes pin to and what the Shot panel shows. The panel on the right is how
 * it changes: Changes (notes to the team, sent as one request), Edit (the words, directly), Shot
 * (another take of the picked shot), Versions (what happened to it). Approve, Request changes,
 * Share and Download sit in the header. Everything reads and writes through the routes the thread
 * and the Lab already use, so the canvas updates in place over realtime as the agents work.
 */

type Panel = "changes" | "edit" | "shot" | "versions";

export function StudioScreen({ postId }: { postId: string }) {
  const post = usePost(postId);
  if (post.isPending) {
    return (
      <LoadingRegion label="Loading the Studio">
        <Skeleton className="h-10 w-72 rounded-md" />
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <Skeleton className="h-[32rem] w-full rounded-2xl" />
          <Skeleton className="h-[32rem] w-full rounded-2xl" />
        </div>
      </LoadingRegion>
    );
  }
  if (post.isError) {
    return (
      <EmptyState
        title="This deliverable can't be opened."
        description={errorMessage(post.error)}
        action={
          <ButtonLink href="/lab" variant="primary">
            Back to ENMO Lab
          </ButtonLink>
        }
      />
    );
  }
  return <Studio post={post.data} />;
}

const TONE: Readonly<Record<DeliverableTone, string>> = {
  working: "border-line text-steel",
  ready: "border-enmo/60 text-enmo",
  done: "border-enmo/70 text-paper",
  warning: "border-amber-300/40 text-amber-200",
};

function Studio({ post }: { post: PostDto }) {
  const client = useClient(post.clientId);
  const campaign = useCampaign(post.campaignId);
  // Agent progress and the post's cards arrive on the campaign's thread channel.
  useRealtimeThread(campaign.data?.threadId);
  const tasks = useCampaignTasks(post.campaignId);
  const taskList = useMemo(() => tasks.data ?? [], [tasks.data]);
  const mode = studioMode(post, taskList);
  const log = useMemo(() => versionLog(post, taskList), [post, taskList]);
  const places = useMemo(() => placesOf(post), [post]);
  const mayEdit = useCan("posts.editCopy");

  const [selected, setSelected] = useState<StudioPlace>(() => places[0] ?? { kind: "caption" });
  const [panel, setPanel] = useState<Panel>("changes");
  const [notes, setNotes] = useState<PinnedNote[]>([]);

  // A revision can drop the place that was picked: fall back to the first one.
  const picked = places.some((place) => placeKey(place) === placeKey(selected))
    ? selected
    : (places[0] ?? { kind: "caption" });

  const status = deliverableStatus(post);
  const kind = DELIVERABLE_KIND[post.type];
  const labHref = withClient("/lab", post.clientId);
  const editable = mayEdit && canEditPost(post);
  const notice = modeNotice(mode, agentsCanRevise(post));

  const items: TabItem[] = [
    {
      id: "changes",
      label: "Changes",
      badge: notes.length > 0 ? <Count value={notes.length} live /> : null,
      content: (
        <ChangesPanel
          post={post}
          mode={mode}
          selected={picked}
          asked={log.filter((entry) => entry.kind === "asked")}
          notes={notes}
          onNotesChange={setNotes}
        />
      ),
    },
    {
      id: "edit",
      label: "Edit",
      content:
        editable && post.copy ? (
          <CopyEditor
            post={post}
            copy={post.copy}
            onSaved={() => setPanel("changes")}
            onCancel={() => setPanel("changes")}
          />
        ) : (
          <p className="text-sm leading-relaxed text-steel">
            {!mayEdit
              ? "Your role can't edit the words here."
              : post.copy === null
                ? "The Copywriter hasn't drafted the words yet."
                : (notice ?? "The words can't be edited while an agent still owes this post work.")}
          </p>
        ),
    },
    {
      id: "shot",
      label: "Shot",
      badge: picked.kind !== "caption" ? <Count value={placeLabel(picked)} /> : null,
      content: <ShotPanel post={post} place={picked} mode={mode} />,
    },
    {
      id: "versions",
      label: "Versions",
      badge: log.length > 0 ? <Count value={log.length} /> : null,
      content: <VersionsPanel entries={log} loading={tasks.isPending} />,
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Link
            href={labHref}
            className="text-xs font-medium text-steel transition-colors duration-200 hover:text-paper"
          >
            ← ENMO Lab
          </Link>
          <h1 className="font-display text-2xl font-medium tracking-tight text-paper">
            <span className="tabular-nums text-steel">{post.ref}</span> · {kind}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-steel">
            <span className="truncate">
              {client.data?.name ?? "…"}
              {campaign.data ? ` · ${campaign.data.name}` : ""}
            </span>
            <span
              className={cx(
                "inline-flex h-6 shrink-0 items-center rounded-full border px-2.5 text-xs font-medium whitespace-nowrap",
                TONE[status.tone],
              )}
            >
              {status.label}
            </span>
            <PlatformChips platforms={post.platforms} compact />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ButtonLink
            href={`/brief/${encodeURIComponent(post.campaignId)}#client-review`}
            variant="ghost"
            size="sm"
          >
            Share with the client
          </ButtonLink>
          <DownloadMenu post={post} />
          <PostActions post={post} size="sm" onEdit={() => setPanel("edit")} />
        </div>
      </header>

      {mode.kind === "attention" ? (
        <p
          role="status"
          className="rounded-xl border border-amber-300/25 bg-amber-300/[0.05] px-4 py-3 text-sm text-amber-100"
        >
          {mode.reason}
        </p>
      ) : mode.kind === "working" ? (
        <p role="status" className="text-sm text-steel">
          <span className="mr-2 inline-block size-1.5 animate-agent-pulse rounded-full bg-enmo align-middle" />
          {mode.line} The canvas updates here as the new version lands.
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <StudioCanvas
          post={post}
          client={client.data}
          places={places}
          selected={picked}
          onSelect={(place) => {
            setSelected(place);
            if (panel === "versions") setPanel(place.kind === "caption" ? "changes" : "shot");
          }}
        />
        <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <Tabs
            label="Studio panels"
            value={panel}
            onValueChange={(id) => setPanel(id as Panel)}
            items={items}
            panelClassName="pt-4"
          />
        </aside>
      </div>
    </div>
  );
}

function Count({ value, live = false }: { value: number | string; live?: boolean }) {
  return (
    <span
      className={cx(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums",
        live ? "bg-enmo-soft text-enmo" : "bg-paper/[0.08] text-paper/80",
      )}
    >
      {value}
    </span>
  );
}
