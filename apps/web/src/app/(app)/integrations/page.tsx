// Integrations moved into the Developer tab.
import { redirect } from "next/navigation";

export default function Page() {
  redirect("/developer?tab=integrations");
}
