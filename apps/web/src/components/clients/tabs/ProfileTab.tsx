"use client";

import type { ClientDto } from "@enmo/shared";
import { BrandKitPanel } from "@/components/profile/BrandKitPanel";
import { SkillFileEditor } from "@/components/profile/SkillFileEditor";
import { useCan } from "@/lib/auth";

/*
 * Profile tab (Phase 2, unit D): the skill file every agent reads about this client, and the brand
 * kit a scan of the client's website proposes. Managers and Admins change them; everyone else reads.
 */

export function ProfileTab({
  client,
  readOnlyReason,
}: {
  client: ClientDto;
  /** Why the viewer can't change this client (their role, or the client is archived); null if they can. */
  readOnlyReason: string | null;
}) {
  // Saving needs clientProfile.write, which Managers and Admins hold.
  const canWrite = useCan("clientProfile.write");
  const reason =
    readOnlyReason ?? (canWrite ? null : "View only · Managers and Admins edit client settings");

  return (
    <div className="flex flex-col gap-12">
      <SkillFileEditor client={client} readOnlyReason={reason} />
      <BrandKitPanel client={client} readOnlyReason={reason} />
    </div>
  );
}
