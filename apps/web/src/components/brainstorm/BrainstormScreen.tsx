"use client";

import { PageHeader } from "@/components/shell/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";

/* Phase 2 placeholder (docs/PHASE_2_PLAN.md): Step A registered the screen; unit C builds it. */
export function BrainstormScreen() {
  return (
    <>
      <PageHeader hidden title="Brainstorm" />
      <EmptyState
        title="Brainstorm is being built."
        description="A notebook per client for links, notes, images and voice notes the whole team can add to."
      />
    </>
  );
}
