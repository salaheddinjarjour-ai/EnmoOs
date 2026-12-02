"use client";

import { t } from "@/i18n";
import type { AgentName } from "@enmo/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { useTeamSkills } from "@/hooks/useTeamSkills";
import { useCan } from "@/lib/auth";
import { CURRENT_WORK_ID } from "./current-work-model";
import { CurrentWork } from "./CurrentWork";
import { AgentMap } from "./map/AgentMap";
import { HOUSE_SKILLS, Roster, shownSkill } from "./Roster";
import { TeachPanel } from "./teach/TeachPanel";

/*
 * The Team screen (docs/ROADMAP_2026-10.md, items 5 and 6): three tabs. Roster is who the agents
 * are and the craft notes they carry, house and taught. Map is the live agent map: who hands work
 * to whom, who is working right now, a replay of the last brief. Teach is where the team uploads
 * notes or documents and the right agents learn from them. The address carries the tab (`?tab=`)
 * so a link opens the right one; a node clicked on the map opens its agent in the roster. The
 * roster also shows the current work (milestone 8): the campaigns in production, each leading to
 * the agents at it.
 */

export type TeamTab = "roster" | "map" | "teach";

const TAB_PARAM = "tab";

export function tabOf(value: string | null): TeamTab {
  return value === "map" || value === "teach" ? value : "roster";
}

export function TeamScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = tabOf(params.get(TAB_PARAM));
  const [selected, setSelected] = useState<AgentName | null>(null);
  const canTeach = useCan("clientProfile.write");
  const skills = useTeamSkills();
  const catalogue = useMemo(
    () => skills.data?.items.map(shownSkill) ?? HOUSE_SKILLS,
    [skills.data],
  );
  const uploads = useMemo(() => skills.data?.uploads ?? [], [skills.data]);
  const taught = catalogue.filter((skill) => skill.source === "team").length;

  const setTab = useCallback(
    (next: string) => {
      const query = new URLSearchParams(params.toString());
      if (next === "roster") query.delete(TAB_PARAM);
      else query.set(TAB_PARAM, next);
      const search = query.toString();
      router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const openInRoster = useCallback(
    (agent: AgentName) => {
      setSelected(agent);
      setTab("roster");
    },
    [setTab],
  );

  const items = useMemo<TabItem[]>(
    () => [
      {
        id: "roster",
        label: t("Roster"),
        content: (
          <Roster
            skills={catalogue}
            selected={selected}
            onSelect={setSelected}
            between={<CurrentWork />}
          />
        ),
      },
      {
        id: "map",
        label: t("Map"),
        content: <AgentMap skills={catalogue} onOpenAgent={openInRoster} />,
      },
      {
        id: "teach",
        label: t("Teach"),
        badge:
          uploads.length > 0 ? (
            <span className="tabular-nums text-xs text-steel">{uploads.length}</span>
          ) : undefined,
        content: <TeachPanel uploads={uploads} canTeach={canTeach} onOpenAgent={openInRoster} />,
      },
    ],
    [catalogue, selected, openInRoster, uploads, canTeach],
  );

  return (
    <>
      <PageHeader
        hidden
        title={t("The Team")}
        wideActions
        description={t(
          "The eight agents that run a brief, what each one knows, and how work moves between them.",
        )}
        actions={
          <>
            <Badge
              tone="muted"
              title={t("Every agent also reads the client's own profile and skill file")}
            >
              {taught > 0
                ? t("{count} notes · {taught} taught", { count: catalogue.length, taught })
                : t("{count} notes", { count: catalogue.length })}
            </Badge>
            <ButtonLink href={`/team#${CURRENT_WORK_ID}`} size="sm" variant="primary">
              {t("View current work")}
            </ButtonLink>
          </>
        }
      />
      <Tabs label={t("Team sections")} items={items} value={tab} onValueChange={setTab} />
    </>
  );
}
