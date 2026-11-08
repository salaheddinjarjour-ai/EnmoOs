"use client";

import type { ClientListItem } from "@enmo/shared";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, ButtonLink, Spinner } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { useDesignSession } from "@/hooks/useDesignSession";
import { useRuntimeCapabilities } from "@/lib/capabilities";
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

/*
 * EnmoLab's Design view (design-model.ts): a thin header line, then the client's OpenDesign
 * project in a frame that fills the rest of the window. The frame opens a one-time link the API
 * gives for this client; reloading, switching client or opening the view again asks for a new
 * one, and the frame is keyed on the link, so a spent link is never opened twice. What the
 * workspace shows inside the frame is its own: this page cannot read it.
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
  const available = capabilities.isSuccess
    ? capabilities.data.design.available
    : capabilities.isError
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
        <div className="flex shrink-0 items-center gap-2">
          {canReload(state) ? (
            <Button size="sm" onClick={again} disabled={state.kind === "opening"}>
              Reload
            </Button>
          ) : null}
          <Button size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
      <Body
        state={state}
        client={client}
        clients={clients}
        onAgain={again}
        onRetryClients={onRetryClients}
      />
    </section>
  );
}

function Body({
  state,
  client,
  clients,
  onAgain,
  onRetryClients,
}: {
  state: DesignState;
  client: ClientListItem | null;
  clients: readonly ClientListItem[];
  onAgain: () => void;
  onRetryClients: () => void;
}) {
  switch (state.kind) {
    case "checking":
    case "opening":
      return (
        <FrameArea>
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
        <FrameArea>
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
            <span dir="auto">{client?.name}</span> is still being set up. Open its project first,
            then design for it here.
          </p>
          <ButtonLink href={setupPath(state.clientId)} variant="primary" size="sm">
            Continue setup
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
            <Button onClick={state.of === "clients" ? onRetryClients : onAgain}>Try again</Button>
          ) : null}
        </div>
      );
  }
}

/**
 * The frame's place: the rest of the window under the header line, measured, since what sits
 * above it (the test-mode line, the client bar, the header's wrapping) varies with the screen.
 */
function FrameArea({ children }: { children: ReactNode }) {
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
      className="h-[calc(100dvh-var(--shell-top)-12rem)] min-h-[22.5rem] w-full min-w-0 overflow-hidden rounded-xl border border-line bg-panel"
    >
      {children}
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
          Choose a client
        </h2>
        <p className="text-sm leading-relaxed text-steel">
          Each client has a design workspace of its own. Choose whose to open, here or in the bar at
          the top.
        </p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {sorted.map((item) => (
          <li key={item.id} className="max-w-full min-w-0">
            <ButtonLink href={designHref(item.id)} className="max-w-full">
              <span dir="auto" className="truncate">
                {item.name}
              </span>
              {item.inSetup ? (
                <span className="text-xs font-normal text-steel">In setup</span>
              ) : null}
            </ButtonLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
