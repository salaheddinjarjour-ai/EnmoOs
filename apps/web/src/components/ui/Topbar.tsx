"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { UserMenu } from "@/components/shell/UserMenu";
import { modeChips, modeSummary, useRuntimeCapabilities, type ModeChip } from "@/lib/capabilities";
import { activeNavItem } from "@/lib/nav";
import { Badge } from "./Badge";
import { SIDEBAR_ID } from "./Sidebar";

/*
 * Top bar of the authenticated shell: the runtime's modes as mono chips from GET /capabilities
 * (what is simulated: MOCK LLM, MOCK VISUALS, DRY-RUN; which provider or engine renders:
 * HIGGSFIELD, MOTION · REMOTION; and what falls short: FIRST CLIP ONLY without a video engine,
 * TikTok SELF_ONLY until the app is audited) and the account menu. `children` is a slot for later
 * additions such as the budget meter (Phase 2). No chips means fully live, so that is only shown
 * once the modes are known: a failed lookup shows "Mode unknown" instead of looking live. Narrower
 * screens get one "Simulated" (or "Limited") badge in place of the chips, never nothing (see
 * ROOMY_CHIPS). On the left, where you are (the sidebar's current screen) and, below the lg
 * breakpoint, the button that opens the sidebar.
 */
export function Topbar({
  children,
  onOpenNav,
  navOpen = false,
}: {
  children?: ReactNode;
  onOpenNav?: () => void;
  navOpen?: boolean;
}) {
  const runtime = useRuntimeCapabilities();
  const chips = runtime.data ? modeChips(runtime.data) : [];
  const simulated = chips.filter((chip) => chip.kind === "simulated");
  const others = chips.filter((chip) => chip.kind !== "simulated");
  const summary = modeSummary(chips);
  const hidden = chips.slice(ROOMY_CHIPS);
  const screen = activeNavItem(usePathname());
  const menuRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(navOpen);

  // Closing the drawer hands focus back to the button that opened it.
  useEffect(() => {
    if (wasOpen.current && !navOpen) menuRef.current?.focus({ preventScroll: true });
    wasOpen.current = navOpen;
  }, [navOpen]);

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-line bg-void/80 px-4 backdrop-blur-md sm:px-6 lg:px-10">
      <div className="flex min-w-0 items-center gap-3">
        {onOpenNav ? (
          <button
            ref={menuRef}
            type="button"
            onClick={onOpenNav}
            aria-label="Open menu"
            aria-expanded={navOpen}
            aria-controls={SIDEBAR_ID}
            className="-ml-1.5 flex size-9 flex-none items-center justify-center rounded-lg text-paper/70 transition-colors hover:bg-paper/[0.05] hover:text-paper lg:hidden"
          >
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              className="size-[18px]"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinecap="round"
            >
              <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h7" />
            </svg>
          </button>
        ) : null}
        <span className="hidden font-mono text-[11px] tracking-[0.24em] whitespace-nowrap text-steel uppercase sm:inline">
          The Arsenal
        </span>
        {screen ? (
          <>
            <span aria-hidden className="hidden text-[13px] text-paper/20 sm:inline">
              /
            </span>
            <span
              key={screen.href}
              className="animate-fade-in truncate text-[14px] font-medium tracking-[-0.006em] text-paper"
            >
              {screen.label}
            </span>
          </>
        ) : null}
      </div>
      <div className="flex flex-none items-center gap-3">
        {runtime.isError && !runtime.data ? (
          <button
            type="button"
            onClick={() => void runtime.refetch()}
            disabled={runtime.isFetching}
            title="Couldn't load the runtime modes, so this may be a mock or dry run. Retry."
            className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper/60"
          >
            <Badge tone="warning">Mode unknown</Badge>
          </button>
        ) : chips.length > 0 ? (
          <>
            <ChipList label="Simulated modes" chips={simulated} offset={0} />
            <ChipList label="Capabilities" chips={others} offset={simulated.length} />
            {hidden.length > 0 ? (
              // Badge is inline-flex itself: the breakpoints go on a wrapper.
              <span className="hidden xl:inline-flex 2xl:hidden">
                <Badge tone="muted" title={hidden.map((chip) => chip.label).join(" · ")}>
                  <span aria-hidden>+{hidden.length}</span>
                  <span className="sr-only">
                    More modes: {hidden.map((chip) => chip.label).join(", ")}
                  </span>
                </Badge>
              </span>
            ) : null}
            {summary ? (
              <Badge
                tone="muted"
                title={chips.map((chip) => chip.label).join(" · ")}
                className="xl:hidden"
              >
                <span aria-hidden>{summary}</span>
                <span className="sr-only">
                  {summary} modes: {chips.map((chip) => chip.label).join(", ")}
                </span>
              </Badge>
            ) : null}
          </>
        ) : null}
        {children}
        <UserMenu />
      </div>
    </header>
  );
}

/*
 * The chips take more room than the bar has below xl (the breadcrumb, live status, budget meter and
 * account menu share it), so they show from xl, the first ROOMY_CHIPS of them (simulated modes
 * first) until 2xl and the rest folded into a "+N" chip; narrower still, one summary badge.
 */
const ROOMY_CHIPS = 3;

function ChipList({
  label,
  chips,
  offset,
}: {
  label: string;
  chips: readonly ModeChip[];
  /** How many chips come before this list's first, for the ROOMY_CHIPS cut. */
  offset: number;
}) {
  if (chips.length === 0) return null;
  return (
    <ul aria-label={label} className="hidden items-center gap-1.5 xl:flex">
      {chips.map((chip, index) => (
        <li
          key={`${chip.kind}:${chip.id}`}
          className={offset + index < ROOMY_CHIPS ? undefined : "hidden 2xl:block"}
        >
          <Badge tone="muted" title={chip.description}>
            {chip.label}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
