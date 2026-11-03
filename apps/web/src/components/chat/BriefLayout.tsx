"use client";

import { useRouter } from "next/navigation";
import { createContext, Suspense, useContext, useMemo, useState, type ReactNode } from "react";
import { CreateClientDialog } from "@/components/clients/CreateClientDialog";
import { websiteNote } from "@/components/clients/new-client";
import { useToast } from "@/components/ui/Toast";
import { withClient } from "@/lib/client-param";
import { BriefSidebar } from "./BriefSidebar";
import { firstBriefText } from "./brief-model";

/*
 * The Brief's frame (UI revision R9, R10), shared by /brief and every thread: clients as projects
 * with their briefs on the left (wide screens; phones pick the client above the composer), the
 * screen on the right. "+ New client" opens here from either side, and a client made this way
 * lands on its first brief, already holding the notes and the brand folder link it was given.
 */

export interface BriefDraft {
  clientId: string;
  text: string;
  /** Changes per new client, so the composer starts over with the new text. */
  nonce: number;
}

interface BriefWorkspace {
  openNewClient: () => void;
  draft: BriefDraft | null;
  /** The composer took the draft: it isn't offered again. */
  clearDraft: () => void;
}

const BriefWorkspaceContext = createContext<BriefWorkspace | null>(null);

export function useBriefWorkspace(): BriefWorkspace | null {
  return useContext(BriefWorkspaceContext);
}

export function BriefLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<BriefDraft | null>(null);
  const workspace = useMemo<BriefWorkspace>(
    () => ({ openNewClient: () => setCreating(true), draft, clearDraft: () => setDraft(null) }),
    [draft],
  );

  return (
    <BriefWorkspaceContext.Provider value={workspace}>
      <div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10">
        <Suspense fallback={<div className="hidden lg:block" />}>
          <BriefSidebar onNewClient={workspace.openNewClient} />
        </Suspense>
        <div className="min-w-0">{children}</div>
      </div>
      <CreateClientDialog
        open={creating}
        withStartingMaterial
        onClose={() => setCreating(false)}
        onCreated={(client, material) => {
          setCreating(false);
          setDraft({ clientId: client.id, text: firstBriefText(material), nonce: Date.now() });
          toast.success(
            `${client.name} added`,
            [
              "The client profile is ready. Finish the first brief and send it to the Manager.",
              websiteNote(client),
            ]
              .filter(Boolean)
              .join(" "),
          );
          router.push(withClient("/brief", client.id));
        }}
      />
    </BriefWorkspaceContext.Provider>
  );
}
