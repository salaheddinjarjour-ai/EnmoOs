"use client";

import { TEAM_TASK_DONE_DAYS_DEFAULT } from "@enmo/shared";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, type ReactNode } from "react";
import { HiggsfieldTour } from "@/components/onboarding/HiggsfieldTour";
import { AssignmentNotice } from "@/components/tasks/AssignmentNotice";
import { openTasksFor } from "@/components/tasks/tasks-model";
import { ToastProvider } from "@/components/ui/Toast";
import { Topbar } from "@/components/ui/Topbar";
import { useApprovals } from "@/hooks/useApprovals";
import { AccountLanguage } from "@/i18n/AccountLanguage";
import { useTeamTasks } from "@/hooks/useTeamTasks";
import { AuthGate, useSession } from "@/lib/auth";
import { RealtimeProvider } from "@/lib/realtime";
import { useCompact } from "@/lib/use-compact";
import { welcomeRedirect } from "@/lib/welcome";
import { CommandPalette } from "./CommandPalette";
import { ContextRail } from "./ContextRail";
import { DryRunBanner } from "./DryRunBanner";
import { NotificationBell } from "./NotificationBell";
import { ProjectBar } from "./ProjectBar";
import { SessionLoading, SessionUnavailable } from "./SessionScreens";
import { TabBar } from "./TabBar";

/**
 * The authenticated shell: session gate, one top bar (the mark, the main destinations, the
 * appearance switch, the jump-to search, the bell, the account menu), the client bar, the screen,
 * the right tools rail and toasts. On a phone (lib/use-compact) the destinations are a bar at the
 * bottom, the client picker sits in the header and the tools are tabs under it, so the screen keeps
 * the whole width. The one realtime stream lives here, so it opens with the session and survives
 * navigation between screens.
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
  const { capabilities, welcome, user } = useSession();
  const compact = useCompact();
  const pathname = usePathname();
  const router = useRouter();
  // The first sign-in prompt (lib/welcome): owed once, from wherever the person landed. The page
  // they were going to is not drawn in the meantime, so it never flashes before the prompt.
  const owesWelcome = welcomeRedirect(welcome, pathname, pathname) !== null;
  useEffect(() => {
    const target = welcomeRedirect(
      welcome,
      pathname,
      `${pathname}${window.location.search}${window.location.hash}`,
    );
    if (target) router.replace(target);
  }, [welcome, pathname, router]);
  // The same query as the Approvals queue, so realtime approval events keep the count current.
  const approvals = useApprovals();
  const waitingOnViewer = (approvals.data ?? []).filter((request) => request.canDecide);
  // The same query as the Tasks board, so a task given to the viewer shows on the tab at once.
  const teamTasks = useTeamTasks(TEAM_TASK_DONE_DAYS_DEFAULT);
  const myOpenTasks = teamTasks.data ? openTasksFor(teamTasks.data.items, user.id) : 0;
  const counts = useMemo(
    () => ({ "/approvals": waitingOnViewer.length, "/tasks": myOpenTasks }),
    [waitingOnViewer.length, myOpenTasks],
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <Topbar capabilities={capabilities} counts={counts} compact={compact}>
        <CommandPalette />
        <NotificationBell approvals={waitingOnViewer} />
      </Topbar>
      <AssignmentNotice tasks={teamTasks.data?.items} meId={user.id} />
      <div className="flex min-w-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Inside the work column, so the rail beside it starts right under the top bar. */}
          <DryRunBanner />
          {compact ? null : <ProjectBar />}
          <main className="flex-1 px-4 pt-5 pb-[calc(var(--shell-bottom)+2rem)] sm:px-6 lg:py-8 xl:px-8">
            <div className="mx-auto w-full max-w-7xl">
              {owesWelcome ? <SessionLoading /> : children}
            </div>
          </main>
        </div>
        {compact ? null : <ContextRail capabilities={capabilities} counts={counts} />}
      </div>
      {compact ? <TabBar capabilities={capabilities} counts={counts} /> : null}
      <AccountLanguage language={user.language} />
      <HiggsfieldTour />
    </div>
  );
}
