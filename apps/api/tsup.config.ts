import { defineConfig } from "tsup";

/*
 * Workspace packages (@enmo/*) are TypeScript source, so they are bundled in; every npm dependency
 * stays external and must therefore be listed in apps/api/package.json (scripts/smoke-api.mjs boots
 * dist/server.js to catch a missing one). Remotion is named external outright: @remotion/renderer
 * spawns its own compositor binary and Chromium from its package directory, so it can never be
 * inlined, and the RemotionAssembler only imports it on its first render.
 */
export default defineConfig({
  entry: {
    server: "src/server.ts",
    worker: "src/worker.ts",
    "create-admin": "src/scripts/create-admin.ts",
    "reset-link": "src/scripts/reset-link.ts",
  },
  format: ["esm"],
  platform: "node",
  target: "node22",
  outDir: "dist",
  noExternal: [/^@enmo\//],
  external: ["remotion", /^@remotion\//],
  sourcemap: true,
  clean: true,
  splitting: true,
});
