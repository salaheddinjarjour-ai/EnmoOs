import type { Metadata } from "next";
import { SupportScreen } from "@/components/legal/SupportScreen";

export const metadata: Metadata = { title: "Support" };

export default function SupportPage() {
  return <SupportScreen />;
}
