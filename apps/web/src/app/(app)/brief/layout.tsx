import type { ReactNode } from "react";
import { BriefLayout } from "@/components/chat/BriefLayout";

/* The Brief's two panes (UI revision R9): clients and their briefs on the left, the screen on the right. */
export default function Layout({ children }: { children: ReactNode }) {
  return <BriefLayout>{children}</BriefLayout>;
}
