import type { Metadata } from "next";
import { Suspense } from "react";
import { ProjectsScreen } from "@/components/projects/ProjectsScreen";

export const metadata: Metadata = { title: "Projects" };

/* The screen reads its view, search and open project from the address, which only the browser knows. */
export default function Page() {
  return (
    <Suspense>
      <ProjectsScreen />
    </Suspense>
  );
}
