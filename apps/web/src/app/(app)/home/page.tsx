import type { Metadata } from "next";
import { HomeScreen } from "@/components/home/HomeScreen";
import { CLIENT_PARAM, LEGACY_CLIENT_PARAM } from "@/lib/client-param";

export const metadata: Metadata = { title: "Home" };

/* The client Home is on lives in the address as `?client=`; the older `?clientId=` still opens it. */
export default async function HomePage({ searchParams }: PageProps<"/home">) {
  const params = await searchParams;
  const named = params[CLIENT_PARAM] || params[LEGACY_CLIENT_PARAM];
  return <HomeScreen clientId={typeof named === "string" ? named : undefined} />;
}
