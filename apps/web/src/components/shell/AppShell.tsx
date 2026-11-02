"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { HiggsfieldTour } from "@/components/onboarding/HiggsfieldTour";
import { Sidebar } from "@/components/ui/Sidebar";
import { ToastProvider } from "@/components/ui/Toast";
import { Topbar } from "@/components/ui/Topbar";
import { useApprovals } from "@/hooks/useApprovals";
import { AuthGate, useSession } from "@/lib/auth";
import { RealtimeProvider } from "@/lib/realtime";
import { CommandPalette } from "./CommandPalette";
import { DryRunBanner } from "./DryRunBanner";
import { NotificationBell } from "./NotificationBell";
import { SessionLoading, SessionUnavailable } from "./SessionScreens";

/**
 * The authenticated shell: session gate, one top bar (the mark, the primary pill navigation, the
 * appearance switch, the jump-to search, the bell, the account menu), the phone drawer and toasts.
 * The one realtime stream lives here, so it opens with the session and survives navigation between
 * screens.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <AuthGate
      loading={<SessionLoading />}
      failed={(retry) => <SessionUnavailable onRetry={retry} />}
    >
      <ToastProvider>
        <RealtimeProvider>
          <SignedInLayout>{children}</SignedInLayout>
        </RealtimeProvider>
      </ToastProvider>
    </AuthGate>
  );
}

function SignedInLayout({ children }: { children: ReactNode }) {
  const { capabilities } = useSession();
  const [navOpen, setNavOpen] = useState(false);
  const openNav = useCallback(() => setNavOpen(true), []);
  const closeNav = useCallback(() => setNavOpen(false), []);
  // The same query as the Approvals Queue, so realtime approval events keep the count current.
  const approvals = useApprovals();
  const waitingOnViewer = (approvals.data ?? []).filter((request) => request.canDecide);
  const counts = useMemo(
    () => ({ "/approvals": waitingOnViewer.length }),
    [waitingOnViewer.length],
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <Sidebar
        capabilities={capabilities}
        counts={counts}
        mobileOpen={navOpen}
        onMobileClose={closeNav}
      />
      <Topbar
        capabilities={capabilities}
        counts={counts}
        onOpenNav={openNav}
        onCloseNav={closeNav}
        navOpen={navOpen}
      >
        <CommandPalette />
        <NotificationBell approvals={waitingOnViewer} />
      </Topbar>
      <DryRunBanner />
      <main className="flex-1 px-4 py-6 sm:px-6 lg:py-8 xl:px-8">
        <div className="mx-auto w-full max-w-7xl">{children}</div>
      </main>
      <HiggsfieldTour />
    </div>
  );
}
