import type { Metadata } from "next";
import { Suspense } from "react";
import { TasksScreen } from "@/components/tasks/TasksScreen";

export const metadata: Metadata = { title: "Tasks" };

/* The screen reads its filters from the address, which only the browser knows. */
export default function Page() {
  return (
    <Suspense>
      <TasksScreen />
    </Suspense>
  );
}
