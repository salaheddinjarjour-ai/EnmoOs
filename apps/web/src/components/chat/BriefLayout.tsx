"use client";

import { Suspense, type ReactNode } from "react";
import { ConversationRail } from "./ConversationRail";

/*
 * The Brief's frame, shared by "New conversation" and every conversation: the chosen client's
 * conversations on the left (wide screens; phones fold them into a disclosure above the page), the
 * page on the right. The client is chosen in the client bar under the top navigation, and a new
 * client is made on its own page (/clients/new): the Brief has no picker or dialog of its own.
 */

export function BriefLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8">
      {/* The rail reads the address, so it waits for it like every screen that does. */}
      <Suspense fallback={<div className="hidden lg:block" />}>
        <ConversationRail />
      </Suspense>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
