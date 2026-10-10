import type { ClientDto } from "@enmo/shared";

/* Phase 2 stub (docs/PHASE_2_PLAN.md): what the client sees and signs off: review links and whether client approval is required. A tab of the client page (Step A); unit A builds it. */
export function ClientAccessTab(_props: {
  client: ClientDto;
  /** Why the viewer can't change this client (their role, or the client is archived); null if they can. */
  readOnlyReason: string | null;
}) {
  return <p className="text-sm text-steel">This part of the client page is being built.</p>;
}
