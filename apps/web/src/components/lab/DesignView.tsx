"use client";

import { rich, t } from "@/i18n";
import type { ClientListItem, DesignArtifactDto } from "@enmo/shared";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, ButtonLink, Spinner } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { AssetDrawer } from "@/components/vault/AssetDrawer";
import { useDesignSession } from "@/hooks/useDesignSession";
import { runtimeView, useRuntimeCapabilities } from "@/lib/capabilities";
import { setupPath } from "@/lib/welcome";
import {
  canReload,
  DESIGN_FRAME_ALLOW,
  DESIGN_FRAME_SANDBOX,
  DESIGN_NOTE,
  DESIGN_OPENING,
  DESIGN_TITLE,
  DESIGN_UNAVAILABLE,
  designFrameHeight,
  designFrameTitle,
  designHref,
  designState,
  designTarget,
  type DesignState,
} from "./design-model";
import { BRING_IN_TITLE } from "./design-sync-model";
import { DesignDraftDialog } from "./DesignDraftDialog";
import { DesignFilesPanel } from "./DesignFilesPanel";

/*
 * EnmoLab's Design view (design-model.ts): a thin header line, then the client's OpenDesign
 * project in a frame that fills the rest of the window. The frame opens a one-time link the API
 * gives for this client; reloading, switching client or opening the view again asks for a new
 * one, and the frame is keyed on the link, so a spent link is never opened twice. What the
 * workspace shows inside the frame is its own: this page cannot read it.
 *
 * "Bring into EnmoLab" (milestone 6) opens the project's files beside the frame (over the page on
 * a phone): a file brought in is copied exactly as it is, and opens as a draft in a dialog, where
 * it is used, downloaded or set aside. A draft in use opens its version in the asset drawer.
 */

export function DesignView({
  client,
  clients,
  clientsLoading,
  clientsError,
  onRetryClients,
  onClose,
}: {
  /** The client in the client bar, or null for none. */
  client: ClientListItem | null;
  clients: readonly ClientListItem[];
  clientsLoading: boolean;
  clientsError: unknown;
  onRetryClients: () => void;
  onClose: () => void;
}) {
  const capabilities = useRuntimeCapabilities();
  // A failed first read whose retry is held (a hidden tab) counts as failed, not as loading.
  const runtime = runtimeView(capabilities);
  const available =
    runtime === "ready"
      ? (capabilities.data?.design.available ?? null)
      : runtime === "failed"
        ? null
        : undefined;
  const request = useDesignSession();
  const [attempt, setAttempt] = useState(0);

  // One request per client and attempt. The ref keeps a double-run effect (React's development
  // checks) from asking twice; a new mount starts empty, so opening the view again asks anew.
  const target = designTarget({ available, clientsLoading, client });
  const wanted = target === null ? null : `${target}\n${attempt}`;
  const asked = useRef<string | null>(null);
  const { mutate, reset } = request;
  useEffect(() => {
    if (asked.current === wanted) return;
    asked.current = wanted;
    if (target === null) reset();
    else mutate(target);
  }, [wanted, target, mutate, reset]);

  const state = designState({
    available,
    clientsLoading,
    clientsError,
    client,
    request: {
      status: request.status,
      clientId: request.variables,
      data: request.data,
      error: request.error,
    },
  });
  const again = () => setAttempt((count) => count + 1);
  const headingId = useId();
  const named = client !== null && state.kind !== "unavailable";

  // The project's files, the draft open in the dialog, and the version open in the drawer.
  const panelId = useId();
  const [filesOpen, setFilesOpen] = useState(false);
  const [draft, setDraft] = useState<DesignArtifactDto | null>(null);
  const [assetId, setAssetId] = useState<string | null>(null);
  const toggleId = useId();
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const canBringIn = client !== null && (state.kind === "open" || state.kind === "opening");
  const showFiles = filesOpen && canBringIn;
  useEffect(() => {
    if (showFiles) panelHeading.current?.focus();
  }, [showFiles]);
  const closeFiles = () => {
    setFilesOpen(false);
    // After the list is gone: while it is a modal sheet, the toggle behind it can't take the focus.
    requestAnimationFrame(() => document.getElementById(toggleId)?.focus());
  };

  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h1
            id={headingId}
            className="font-display text-base leading-snug font-semibold tracking-tight [overflow-wrap:anywhere] text-paper"
          >
            {DESIGN_TITLE}
            {named ? (
              <>
                {" · "}
                <span dir="auto">{client.name}</span>
              </>
            ) : null}
          </h1>
          {named && state.kind !== "in-setup" ? (
            <p className="max-w-3xl text-xs leading-relaxed text-pretty text-steel">
              {DESIGN_NOTE}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {canBringIn ? (
            <Button
              id={toggleId}
              size="sm"
              variant={showFiles ? "secondary" : "primary"}
              aria-expanded={showFiles}
              aria-controls={showFiles ? panelId : undefined}
              onClick={() => setFilesOpen((open) => !open)}
            >
              {BRING_IN_TITLE}
            </Button>
          ) : null}
          {canReload(state) ? (
            <Button size="sm" onClick={again} disabled={state.kind === "opening"}>
              {t("Reload")}
            </Button>
          ) : null}
          <Button size="sm" onClick={onClose}>
            {t("Close")}
          </Button>
        </div>
      </div>
      <Body
        state={state}
        client={client}
        clients={clients}
        onAgain={again}
        onRetryClients={onRetryClients}
        aside={
          showFiles && client ? (
            <DesignFilesPanel
              // A new client is a new list: nothing of the last one's is kept, its errors included.
              key={client.id}
              id={panelId}
              client={{ id: client.id, name: client.name }}
              ready={state.kind === "open"}
              headingRef={panelHeading}
              onClose={closeFiles}
              onBroughtIn={setDraft}
            />
          ) : null
        }
      />
      <DesignDraftDialog
        artifact={draft}
        onClose={() => setDraft(null)}
        onOpenAsset={(id) => {
          setDraft(null);
          setAssetId(id);
        }}
      />
      <AssetDrawer assetId={assetId} onClose={() => setAssetId(null)} />
    </section>
  );
}

function Body({
  state,
  client,
  clients,
  onAgain,
  onRetryClients,
  aside,
}: {
  state: DesignState;
  client: ClientListItem | null;
  clients: readonly ClientListItem[];
  onAgain: () => void;
  onRetryClients: () => void;
  /** The project's files, beside the frame. */
  aside: ReactNode;
}) {
  switch (state.kind) {
    case "checking":
    case "opening":
      return (
        <FrameArea aside={aside}>
          <div
            role="status"
            aria-live="polite"
            className="flex size-full items-center justify-center gap-2.5 px-4 text-sm text-steel"
          >
            <Spinner />
            {DESIGN_OPENING}
          </div>
        </FrameArea>
      );
    case "open":
      return (
        <FrameArea aside={aside}>
          {/* Keyed on the link: a new link is a new frame, and a link is never opened twice. */}
          <iframe
            key={state.enterUrl}
            src={state.enterUrl}
            title={designFrameTitle(client?.name ?? "")}
            allow={DESIGN_FRAME_ALLOW}
            sandbox={DESIGN_FRAME_SANDBOX}
            className="block size-full border-0"
          />
        </FrameArea>
      );
    case "unavailable":
      return (
        <p className="rounded-xl border border-line bg-panel px-4 py-3 text-sm text-paper">
          {DESIGN_UNAVAILABLE}
        </p>
      );
    case "in-setup":
      return (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-strong bg-raised px-4 py-3"
        >
          <p className="min-w-0 text-sm text-paper">
            {rich(
              "{client} is still being set up. Open its project first, then design for it here.",
              { client: <span dir="auto">{client?.name}</span> },
            )}
          </p>
          <ButtonLink href={setupPath(state.clientId)} variant="primary" size="sm">
            {t("Continue setup")}
          </ButtonLink>
        </div>
      );
    case "choose-client":
      return <ChooseClient clients={clients} />;
    case "failed":
      return (
        <div className="flex flex-col items-start gap-4">
          <FormAlert>{state.message}</FormAlert>
          {state.retry ? (
            <Button onClick={state.of === "clients" ? onRetryClients : onAgain}>
              {t("Try again")}
            </Button>
          ) : null}
        </div>
      );
  }
}

/**
 * The frame's place: the rest of the window under the header line, measured, since what sits
 * above it (the test-mode line, the client bar, the header's wrapping) varies with the screen.
 * The file list, when open, takes its right side on a wide screen.
 */
function FrameArea({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const top = element.getBoundingClientRect().top + window.scrollY;
      const main = element.closest("main");
      const gap = main ? Number.parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      setHeight(designFrameHeight(window.innerHeight, top, gap));
    };
    measure();
    window.addEventListener("resize", measure);
    // What is above can change without the window changing (a line that wraps or goes away).
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => {
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, []);
  return (
    <div
      ref={ref}
      style={height === null ? undefined : { height }}
      className="flex h-[calc(100dvh-var(--shell-top)-var(--shell-bottom)-12rem)] min-h-[22.5rem] w-full min-w-0 overflow-hidden rounded-xl border border-line bg-panel"
    >
      <div className="h-full min-w-0 flex-1">{children}</div>
      {aside}
    </div>
  );
}

/** No client in the client bar: whose workspace? Each client's opens its own project. */
function ChooseClient({ clients }: { clients: readonly ClientListItem[] }) {
  const sorted = [...clients].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section
      aria-labelledby="design-choose-client"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-panel p-5"
    >
      <div className="flex flex-col gap-1">
        <h2
          id="design-choose-client"
          className="font-display text-lg font-semibold tracking-tight text-paper"
        >
          {t("Choose a client")}
        </h2>
        <p className="text-sm leading-relaxed text-steel">
          {t(
            "Each client has a design workspace of its own. Choose whose to open, here or in the bar at the top.",
          )}
        </p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {sorted.map((item) => (
          <li key={item.id} className="max-w-full min-w-0">
            <ButtonLink href={designHref(item.id)} className="max-w-full">
              <span dir="auto" className="truncate text-app-start">
                {item.name}
              </span>
              {item.inSetup ? (
                <span className="text-xs font-normal text-steel">{t("In setup")}</span>
              ) : null}
            </ButtonLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
