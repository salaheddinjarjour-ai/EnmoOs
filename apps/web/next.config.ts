import path from "node:path";
import type { NextConfig } from "next";

const monorepoRoot = path.join(import.meta.dirname, "../..");

/*
 * Deployed to Cloudflare Workers through @opennextjs/cloudflare (`pnpm build:cf`). The app is a thin
 * client of the API: no middleware/proxy.ts (OpenNext has no Node middleware), no image optimiser,
 * and no Cloudflare bindings, so initOpenNextCloudflareForDev() is not needed for `next dev`.
 */
/*
 * Nothing is meant to frame the admin console (clickjacking), and the one-time /invite/<token> URL
 * must never leave in a Referer. The API is called with CORS fetches, which send Origin whatever
 * the referrer policy, so the API's CSRF origin check is unaffected. OpenNext applies these too.
 */
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Content-Type-Options", value: "nosniff" },
];

/*
 * ENMO_WEB_TARGET=node builds for a plain Node host instead (Hostinger, docs/HOSTINGER.md): a
 * standalone server, where src/app/v1 and src/app/files proxy the API. Next's own gzip is off there
 * so the proxied SSE stream is never held back; the host's web server compresses responses.
 */
const nodeTarget = process.env.ENMO_WEB_TARGET === "node";

/** The two zod modules that re-export all of its locales (see zod-english-only.cjs). */
const ZOD_LOCALE_REEXPORTS = /[\\/]zod[\\/]v4[\\/](core[\\/]index|classic[\\/]external)\.js$/;

const nextConfig: NextConfig = {
  ...(nodeTarget ? { output: "standalone" as const, compress: false } : {}),
  reactStrictMode: true,
  poweredByHeader: false,
  // @enmo/motion: the EnmoReel composition the video preview plays with @remotion/player.
  transpilePackages: ["@enmo/shared", "@enmo/motion"],
  images: { unoptimized: true },
  outputFileTracingRoot: monorepoRoot,
  turbopack: {
    root: monorepoRoot,
    rules: {
      // Every page carried zod's error messages in some forty languages; the browser keeps English.
      "*.js": {
        condition: { all: ["browser", { path: ZOD_LOCALE_REEXPORTS }] },
        loaders: [path.join(import.meta.dirname, "zod-english-only.cjs")],
      },
    },
  },
  headers: () => Promise.resolve([{ source: "/:path*", headers: SECURITY_HEADERS }]),
  // `next dev` would otherwise write AGENTS.md and CLAUDE.md into apps/web when an agent runs it.
  agentRules: false,
};

export default nextConfig;
