import type { MetadataRoute } from "next";
import { THEME_COLOR } from "@/lib/theme";

/*
 * Lets a phone (or Chrome on a computer) add ENMO OS to the home screen and open it as its own app,
 * without the browser's bars. Holding the icon offers the three places people open most from a
 * phone. The icons are the brand's O on the hero green (scripts/app-icons.mjs draws them).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/home",
    name: "ENMO OS",
    short_name: "ENMO OS",
    description: "Plan, make, approve and schedule client content.",
    start_url: "/home",
    scope: "/",
    display: "standalone",
    orientation: "any",
    theme_color: THEME_COLOR.light,
    background_color: "#f3f6f4",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      { name: "Approvals", url: "/approvals" },
      { name: "My tasks", url: "/tasks?view=mine" },
      { name: "New request", url: "/brief" },
    ],
  };
}
