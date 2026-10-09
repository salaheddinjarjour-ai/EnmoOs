"use client";

import { useCallback, useState, type ReactNode } from "react";
import { HiggsfieldTour } from "@/components/onboarding/HiggsfieldTour";
import { Sidebar } from "@/components/ui/Sidebar";
import { ToastProvider } from "@/components/ui/Toast";
import { Topbar } from "@/components/ui/Topbar";
import { useApprovals } from "@/hooks/useApprovals";
import { AuthGate, useSession } from "@/lib/auth";
import { RealtimeProvider } from "@/lib/realtime";
import { NotificationBell } from "./NotificationBell";
import { QuickLinks } from "./QuickLinks";
import { SessionLoading, SessionUnavailable } from "./SessionScreens";

/**
 * The authenticated shell: session gate, primary navigation, top bar (quick links, the bell, the
 * account menu) and toasts. The one realtime stream lives here, so it opens with the session and
 * survives navigation between screens.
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

  return (
    <div className="flex min-h-dvh">
      <Sidebar
        capabilities={capabilities}
        counts={{ "/approvals": waitingOnViewer.length }}
        mobileOpen={navOpen}
        onMobileClose={closeNav}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          onOpenNav={openNav}
          navOpen={navOpen}
          center={<QuickLinks approvals={waitingOnViewer.length} />}
        >
          <NotificationBell approvals={waitingOnViewer} />
        </Topbar>
        <main className="flex-1 px-5 py-8 sm:px-8 lg:px-10 lg:py-10">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
      </div>
      <HiggsfieldTour />
    </div>
  );
}
