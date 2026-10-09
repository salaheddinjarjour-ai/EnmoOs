import { redirect } from "next/navigation";

/* The Vault became ENMO Lab (UI revision R15); old links, `?asset=` included, land in the Lab. */
export default async function VaultPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      params.append(key, item);
    }
  }
  const query = params.toString();
  redirect(query ? `/lab?${query}` : "/lab");
}
