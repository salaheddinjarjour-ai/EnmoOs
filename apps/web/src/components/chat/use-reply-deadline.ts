"use client";

import type { CampaignDto, ChatMessageDto } from "@enmo/shared";
import { useEffect, useState } from "react";
import { productionReplyDeadline } from "./thread-model";

/** Renders again when a production reply is overdue, so the composer doesn't wait on it for good. */
export function useReplyDeadline(
  campaign: Pick<CampaignDto, "status" | "latestGraph">,
  messages: readonly ChatMessageDto[],
): void {
  const [, setExpired] = useState(0);
  const deadline = productionReplyDeadline(campaign, messages);
  useEffect(() => {
    if (deadline === null) return;
    const wait = deadline - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => setExpired((count) => count + 1), wait + 50);
    return () => clearTimeout(timer);
  }, [deadline]);
}
