"use client";

import type { AgentName } from "@enmo/shared";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { AgentActivityDrawer } from "./AgentActivityDrawer";

/*
 * Lets anything in a campaign thread open the activity drawer for one agent: the progress rows,
 * the Manager's thinking line, its note on a step that didn't go through, and a recorded event
 * (which opens it on that event's task). Without a provider (another page), those stay plain text.
 */

interface AgentActivityContextValue {
  /** Opens the drawer on an agent's work; with `taskId`, on that task's. */
  open: (agent: AgentName, taskId?: string) => void;
}

const AgentActivityContext = createContext<AgentActivityContextValue | null>(null);

export function AgentActivityProvider({
  campaignId,
  children,
}: {
  campaignId: string;
  children: ReactNode;
}) {
  const [target, setTarget] = useState<{ agent: AgentName; taskId: string | null } | null>(null);
  const [isOpen, setOpen] = useState(false);
  const open = useCallback((agent: AgentName, taskId?: string) => {
    setTarget({ agent, taskId: taskId ?? null });
    setOpen(true);
  }, []);
  const value = useMemo(() => ({ open }), [open]);

  return (
    <AgentActivityContext value={value}>
      {children}
      <AgentActivityDrawer
        campaignId={campaignId}
        agent={target?.agent ?? null}
        taskId={target?.taskId ?? null}
        open={isOpen}
        onClose={() => setOpen(false)}
      />
    </AgentActivityContext>
  );
}

/** Opens the drawer for an agent; null outside a campaign thread. */
export function useAgentActivity(): AgentActivityContextValue | null {
  return useContext(AgentActivityContext);
}
