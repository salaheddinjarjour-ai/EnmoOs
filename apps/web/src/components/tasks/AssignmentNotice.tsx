"use client";

import { t } from "@/i18n";
import type { TeamTaskCardDto } from "@enmo/shared";
import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui/Toast";
import { myOpenTaskIds, newlyGivenToMe } from "./tasks-model";

/*
 * Says so when a teammate gives the viewer a task, wherever they are in the app: the board's
 * query refreshes over realtime, and a task that wasn't theirs a moment ago now is. The first load
 * says nothing (those tasks were already there), and neither does a task the viewer gave themself.
 */
export function AssignmentNotice({
  tasks,
  meId,
}: {
  tasks: readonly TeamTaskCardDto[] | undefined;
  meId: string;
}) {
  const toast = useToast();
  const known = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!tasks) return;
    if (known.current !== null) {
      const fresh = newlyGivenToMe(known.current, tasks, meId);
      if (fresh.length === 1) {
        const [task] = fresh;
        toast.show({
          title: t("{createdBy} gave you #{number}", {
            createdBy: task!.createdBy?.name ?? t("A teammate"),
            number: task!.number,
          }),
          description: task!.title,
          tone: "info",
          action: { label: t("See my tasks"), href: "/tasks?view=mine" },
        });
      } else if (fresh.length > 1) {
        toast.show({
          title: t("You have {count} new tasks", { count: fresh.length }),
          tone: "info",
          action: { label: t("See my tasks"), href: "/tasks?view=mine" },
        });
      }
    }
    known.current = myOpenTaskIds(tasks, meId);
  }, [tasks, meId, toast]);

  return null;
}
