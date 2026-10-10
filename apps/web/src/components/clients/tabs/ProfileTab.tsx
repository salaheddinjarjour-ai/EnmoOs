import type { ClientDto } from "@enmo/shared";

/* Phase 2 stub (docs/PHASE_2_PLAN.md): the client's skill file and its brand kit from the website. A tab of the client page (Step A); unit D builds it. */
export function ProfileTab(_props: {
  client: ClientDto;
  /** Why the viewer can't change this client (their role, or the client is archived); null if they can. */
  readOnlyReason: string | null;
}) {
  return <p className="text-sm text-steel">This part of the client page is being built.</p>;
}
