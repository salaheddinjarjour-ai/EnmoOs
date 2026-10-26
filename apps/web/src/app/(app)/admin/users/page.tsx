import type { Metadata } from "next";
import { TeamScreen } from "@/components/admin/TeamScreen";

// Named as the account menu names it, so the menu item and the page agree.
export const metadata: Metadata = { title: "Admin" };

export default function AdminUsersPage() {
  return <TeamScreen />;
}
