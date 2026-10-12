import type { Metadata } from "next";
import { DeveloperScreen } from "@/components/developer/DeveloperScreen";

export const metadata: Metadata = { title: "Developer" };

export default function Page() {
  return <DeveloperScreen />;
}
