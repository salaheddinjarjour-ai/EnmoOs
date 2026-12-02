"use client";

import { t } from "@/i18n";
import { CUT_NOTE_MAX_CHARS, specTimeline, type PostDto } from "@enmo/shared";
import Link from "next/link";
import { useEffect, useMemo, useReducer, useState } from "react";
import { agentsCanRevise } from "@/components/clips/clip-post-model";
import {
  DELIVERABLE_KIND,
  deliverableStatus,
  type DeliverableTone,
} from "@/components/lab/lab-model";
import { CopyEditor } from "@/components/post/CopyEditor";
import { PlatformChips } from "@/components/post/PlatformChips";
import { canEditPost, PostActions } from "@/components/post/PostActions";
import { Button, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Name } from "@/components/ui/Name";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useCampaign, useCampaignTasks } from "@/hooks/useCampaigns";
import { useClient } from "@/hooks/useClients";
import { usePost, useRestoreCut, useSaveCut } from "@/hooks/usePosts";
import { errorMessage, fieldErrors } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { withClient } from "@/lib/client-param";
import { usePageClient } from "@/lib/current-client";
import { useRealtimeThread } from "@/lib/realtime";
import { ChangesPanel } from "./ChangesPanel";
import {
  cutReducer,
  cutRequestOf,
  draftIssues,
  draftOf,
  isDirty,
  issuesByPath,
  whyNoDraft,
  type CutDraft,
} from "./cut-draft";
import { DesignPanel } from "./DesignPanel";
import { DownloadMenu } from "./DownloadMenu";
import { LayoutPanel } from "./LayoutPanel";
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
 * The Studio (docs/LAB_STUDIO_PLAN.md, docs/ROADMAP_2026-10.md item 1): one deliverable, open.
 * The canvas on the left shows it as each platform gets it; a reel plays the editor's draft live
 * with a timeline under it. The panel on the right is how it changes: Changes (notes to the team,
 * sent as one request), Design or Layout (everything about the cut, directly: words, scenes,
 * timing, cards, music, the end card, a photo post's frames), Edit (the captions and the rest of
 * the words), Shot (another take of the picked shot), Versions (what happened to it, with Restore
 * for a saved cut). Save writes the cut with no agent call; the platform cut renders again in
 * place and the next round opens on it. Approve, Request changes, Share and Download sit in the
 * header.
 */

type Panel = "changes" | "design" | "edit" | "shot" | "versions";

export function StudioScreen({ postId }: { postId: string }) {
  const post = usePost(postId);
  if (post.isPending) {
    return (
      <LoadingRegion label={t("Loading the Studio")}>
        <Skeleton className="h-10 w-72 rounded-md" />
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <Skeleton className="h-[32rem] w-full rounded-2xl" />
          <Skeleton className="h-[32rem] w-full rounded-2xl" />
        </div>
      </LoadingRegion>
    );
  }
  if (post.isError) {
    return (
      <EmptyState
        title={t("This deliverable can't be opened.")}
        description={errorMessage(post.error)}
        action={
          <ButtonLink href="/lab" variant="primary">
            {t("Back to EnmoLab")}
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

/** The draft the reducer starts from: the saved post's, or an empty stand-in while there is none. */
function initialDraft(post: PostDto): CutDraft {
  return (
    draftOf(post) ?? {
      copy: post.copy ?? {
        caption: "",
        hashtags: [],
        cta: "",
        altText: "",
        platformCaptions: [],
        script: null,
        slides: null,
        onScreenText: null,
      },
      spec: null,
      frames: null,
      order: null,
      note: "",
    }
  );
}

function Studio({ post }: { post: PostDto }) {
  const client = useClient(post.clientId);
  usePageClient(post.clientId);
  const campaign = useCampaign(post.campaignId);
  // Agent progress and the post's cards arrive on the campaign's thread channel.
  useRealtimeThread(campaign.data?.threadId);
  const tasks = useCampaignTasks(post.campaignId);
  const taskList = useMemo(() => tasks.data ?? [], [tasks.data]);
  const toast = useToast();
  const mode = studioMode(post, taskList);
  const log = useMemo(() => versionLog(post, taskList), [post, taskList]);
  const places = useMemo(() => placesOf(post), [post]);
  const mayEdit = useCan("posts.editCopy");

  const saved = useMemo(() => draftOf(post), [post]);
  const [draft, dispatch] = useReducer(cutReducer, post, initialDraft);
  const dirty = saved !== null && isDirty(draft, saved);
  // The saved post moved on (a render landed, the team revised it): a draft nobody touched follows it.
  useEffect(() => {
    if (saved && !isDirty(draft, saved)) return;
    if (saved && !dirty) dispatch({ type: "reset", draft: saved });
    // Only when the saved cut changes; the draft itself is what we compare against.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);

  const save = useSaveCut(post.id);
  const restore = useRestoreCut(post.id);
  const [submitted, setSubmitted] = useState<CutDraft | null>(null);
  const [selected, setSelected] = useState<StudioPlace>(() => places[0] ?? { kind: "caption" });
  const [card, setCard] = useState<number | null>(null);
  const [seek, setSeek] = useState<{ sec: number; key: number } | null>(null);
  const [notes, setNotes] = useState<PinnedNote[]>([]);
  const editable = mayEdit && canEditPost(post) && saved !== null;
  const [panel, setPanel] = useState<Panel>(editable ? "design" : "changes");

  // A revision can drop the place that was picked: fall back to the first one.
  const picked = places.some((place) => placeKey(place) === placeKey(selected))
    ? selected
    : (places[0] ?? { kind: "caption" });

  const localIssues = useMemo(() => draftIssues(draft, client.data), [draft, client.data]);
  const serverIssues = useMemo(() => {
    if (submitted !== draft || !save.error) return new Map<string, string>();
    return new Map(Object.entries(fieldErrors(save.error)));
  }, [submitted, draft, save.error]);
  const issues = useMemo(() => {
    const merged = new Map(issuesByPath(localIssues));
    for (const [path, message] of serverIssues) merged.set(path, message);
    return merged;
  }, [localIssues, serverIssues]);

  const status = deliverableStatus(post);
  const kind = DELIVERABLE_KIND[post.type];
  const labHref = withClient("/lab", post.clientId);
  const notice = modeNotice(mode, agentsCanRevise(post));
  const noDraft = whyNoDraft(post);
  const reel = draft.spec !== null;

  function pickCard(cardIndex: number | null) {
    setCard(cardIndex);
    const script = draft.copy.script;
    if (cardIndex === null || picked.kind !== "scene" || !script || !draft.spec) return;
    const timing = specTimeline(script, draft.spec).scenes[picked.index]?.cards[cardIndex];
    if (timing) setSeek({ sec: timing.startSec, key: Date.now() });
  }

  function submit() {
    if (!dirty || localIssues.length > 0) return;
    setSubmitted(draft);
    save.mutate(cutRequestOf(draft), {
      onSuccess: () => {
        setCard(null);
        toast.success(
          t("{ref} saved", { ref: post.ref }),
          t("The new cut is rendering; it lands here in place."),
        );
      },
    });
  }

  function restoreVersion(versionId: string) {
    restore.mutate(
      { versionId },
      {
        onSuccess: () =>
          toast.success(
            t("{ref} restored", { ref: post.ref }),
            t("That version is rendering again."),
          ),
        onError: (caught) => toast.error(t("Couldn't restore it"), errorMessage(caught)),
      },
    );
  }

  const items: TabItem[] = [
    {
      id: "changes",
      label: t("Changes"),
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
      id: "design",
      label: reel ? t("Design##panel") : t("Layout"),
      badge: issues.size > 0 ? <Count value={issues.size} warn /> : null,
      content:
        saved === null ? (
          <p className="text-sm leading-relaxed text-steel">{noDraft}</p>
        ) : reel && draft.copy.script ? (
          <DesignPanel
            copy={draft.copy}
            spec={draft.spec!}
            position={picked.kind === "scene" ? picked.index : 0}
            cardIndex={picked.kind === "scene" ? card : null}
            editable={editable}
            issues={issues}
            dispatch={dispatch}
            onPickCard={pickCard}
          />
        ) : (
          <LayoutPanel
            post={post}
            draft={draft}
            place={picked}
            editable={editable}
            issues={issues}
            dispatch={dispatch}
          />
        ),
    },
    {
      id: "edit",
      label: t("Edit"),
      content:
        mayEdit && canEditPost(post) && post.copy ? (
          <CopyEditor
            post={post}
            copy={post.copy}
            onSaved={() => setPanel("changes")}
            onCancel={() => setPanel("changes")}
          />
        ) : (
          <p className="text-sm leading-relaxed text-steel">
            {!mayEdit
              ? t("Your role can't edit the words here.")
              : post.copy === null
                ? t("The Copywriter hasn't drafted the words yet.")
                : (notice ??
                  t("The words can't be edited while an agent still owes this post work."))}
          </p>
        ),
    },
    {
      id: "shot",
      label: t("Shot"),
      badge: picked.kind !== "caption" ? <Count value={placeLabel(picked)} /> : null,
      content: <ShotPanel post={post} place={picked} mode={mode} />,
    },
    {
      id: "versions",
      label: t("Versions"),
      badge: log.length > 0 ? <Count value={log.length} /> : null,
      content: (
        <VersionsPanel
          entries={log}
          loading={tasks.isPending}
          canRestore={editable && !dirty}
          restoring={restore.isPending}
          onRestore={restoreVersion}
        />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Link
            href={labHref}
            className="text-xs font-medium text-steel transition-colors duration-200 hover:text-paper max-lg:hidden"
          >
            {t("← EnmoLab")}
          </Link>
          <h1 className="font-display text-2xl font-medium tracking-tight text-paper">
            <span className="tabular-nums text-steel">{post.ref}</span> · {kind}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-steel">
            <span className="names-row truncate">
              <Name>{client.data?.name ?? "…"}</Name>
              {campaign.data ? (
                <>
                  {" · "}
                  <Name>{campaign.data.name}</Name>
                </>
              ) : null}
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
            {t("Share with the client")}
          </ButtonLink>
          <DownloadMenu post={post} />
          <PostActions
            post={post}
            size="sm"
            onEdit={() => setPanel("edit")}
            className="max-sm:order-first max-sm:w-full max-sm:[&>button]:flex-1"
          />
        </div>
      </header>

      {mode.kind === "attention" ? (
        <p
          role="status"
          dir="auto"
          className="rounded-xl border border-amber-300/25 bg-amber-300/[0.05] px-4 py-3 text-sm text-amber-100 text-app-start"
        >
          {mode.reason}
        </p>
      ) : mode.kind === "working" || mode.kind === "rendering" ? (
        <p role="status" className="text-sm text-steel">
          <span className="me-2 inline-block size-1.5 animate-agent-pulse rounded-full bg-enmo align-middle" />
          {mode.kind === "rendering"
            ? t("Rendering the new cut. It lands here in place.")
            : t("{line} The canvas updates here as the new version lands.", { line: mode.line })}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <StudioCanvas
          post={post}
          draft={saved ? draft : null}
          client={client.data}
          places={places}
          selected={picked}
          card={card}
          editable={editable}
          issues={issues}
          seek={seek}
          dispatch={dispatch}
          onSelect={(place) => {
            setSelected(place);
            setCard(null);
            if (panel === "versions" || panel === "shot") {
              setPanel(place.kind === "caption" ? "changes" : editable ? "design" : "shot");
            }
          }}
          onCard={(cardIndex) => {
            setCard(cardIndex);
            if (cardIndex !== null && editable) setPanel("design");
          }}
        />
        <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <Tabs
            label={t("Studio panels")}
            value={panel}
            onValueChange={(id) => setPanel(id as Panel)}
            items={items}
            panelClassName="pt-4"
          />
          {editable && dirty ? (
            <div
              role="region"
              aria-label={t("Unsaved changes")}
              className="sticky bottom-[calc(var(--shell-bottom)+0.5rem)] z-10 mt-4 flex flex-col gap-2 rounded-xl border border-enmo/40 bg-panel p-3 shadow-[0_-12px_32px_-16px_rgb(0_0_0/0.8)]"
            >
              <Input
                label={t("Name this version")}
                labelHidden
                placeholder={t("Name this version (optional)")}
                value={draft.note}
                maxLength={CUT_NOTE_MAX_CHARS}
                onChange={(event) => dispatch({ type: "note", note: event.target.value })}
              />
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 truncate text-xs text-steel">
                  {localIssues.length > 0
                    ? t("{count} to fix: {message}", {
                        count: localIssues.length,
                        message: localIssues[0]!.message,
                      })
                    : save.isError && submitted === draft
                      ? errorMessage(save.error)
                      : t("Save re-renders the cut in place.")}
                </p>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => saved && dispatch({ type: "reset", draft: saved })}
                    disabled={save.isPending}
                  >
                    {t("Discard")}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={submit}
                    loading={save.isPending}
                    disabled={localIssues.length > 0}
                  >
                    {t("Save")}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function Count({
  value,
  live = false,
  warn = false,
}: {
  value: number | string;
  live?: boolean;
  warn?: boolean;
}) {
  return (
    <span
      className={cx(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums",
        warn
          ? "bg-red-400/20 text-red-200"
          : live
            ? "bg-enmo-soft text-enmo"
            : "bg-paper/[0.08] text-paper/80",
      )}
    >
      {value}
    </span>
  );
}
