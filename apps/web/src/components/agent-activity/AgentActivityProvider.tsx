"use client";

import type { AgentName } from "@enmo/shared";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { AgentActivityDrawer } from "./AgentActivityDrawer";

/*
 * Lets anything in a campaign thread open the activity drawer for one agent: the progress rows,
 * the Manager's thinking line, and its note on a step that didn't go through. Without a provider
 * (another page), those stay plain text.
 */

interface AgentActivityContextValue {
  open: (agent: AgentName) => void;
}

const AgentActivityContext = createContext<AgentActivityContextValue | null>(null);

export function AgentActivityProvider({
  campaignId,
  children,
}: {
  campaignId: string;
  children: ReactNode;
}) {
  const [agent, setAgent] = useState<AgentName | null>(null);
  const [isOpen, setOpen] = useState(false);
  const open = useCallback((next: AgentName) => {
    setAgent(next);
    setOpen(true);
  }, []);
  const value = useMemo(() => ({ open }), [open]);

  return (
    <AgentActivityContext value={value}>
      {children}
      <AgentActivityDrawer
        campaignId={campaignId}
        agent={agent}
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
