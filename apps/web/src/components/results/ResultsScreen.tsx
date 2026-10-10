"use client";

import { PageHeader } from "@/components/shell/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";

/* Phase 2 placeholder (docs/PHASE_2_PLAN.md): Step A registered the screen; unit E builds it. */
export function ResultsScreen() {
  return (
    <>
      <PageHeader hidden title="Results" />
      <EmptyState
        title="Results is being built."
        description="How each client's posts performed, what needs attention, and the reports that go to the client."
      />
    </>
  );
}
