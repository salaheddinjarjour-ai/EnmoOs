"use client";

import { useMemo, type ReactNode } from "react";
import { HiggsfieldTour } from "@/components/onboarding/HiggsfieldTour";
import { ToastProvider } from "@/components/ui/Toast";
import { Topbar } from "@/components/ui/Topbar";
import { useApprovals } from "@/hooks/useApprovals";
import { AuthGate, useSession } from "@/lib/auth";
import { RealtimeProvider } from "@/lib/realtime";
import { CommandPalette } from "./CommandPalette";
import { ContextRail } from "./ContextRail";
import { DryRunBanner } from "./DryRunBanner";
import { NotificationBell } from "./NotificationBell";
import { ProjectBar } from "./ProjectBar";
import { SessionLoading, SessionUnavailable } from "./SessionScreens";

/**
 * The authenticated shell: session gate, one top bar (the mark, the seven main destinations, the
 * appearance switch, the jump-to search, the bell, the account menu), the client bar, the screen,
 * the right tools rail and toasts. The one realtime stream lives here, so it opens with the
 * session and survives navigation between screens.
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
  // The same query as the Approvals queue, so realtime approval events keep the count current.
  const approvals = useApprovals();
  const waitingOnViewer = (approvals.data ?? []).filter((request) => request.canDecide);
  const counts = useMemo(
    () => ({ "/approvals": waitingOnViewer.length }),
    [waitingOnViewer.length],
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <Topbar capabilities={capabilities} counts={counts}>
        <CommandPalette />
        <NotificationBell approvals={waitingOnViewer} />
      </Topbar>
      <div className="flex min-w-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Inside the work column, so the rail beside it starts right under the top bar. */}
          <DryRunBanner />
          <ProjectBar />
          <main className="flex-1 px-4 py-6 sm:px-6 lg:py-8 xl:px-8">
            <div className="mx-auto w-full max-w-7xl">{children}</div>
          </main>
        </div>
        <ContextRail capabilities={capabilities} counts={counts} />
      </div>
      <HiggsfieldTour />
    </div>
  );
}
