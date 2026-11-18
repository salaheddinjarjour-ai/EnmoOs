#!/usr/bin/env node
// @ts-check
/*
 * Builds ENMO OS for Hostinger's Node.js web apps (docs/HOSTINGER.md) and writes two uploads:
 *
 *   dist-hostinger/enmo-api.zip  api.enmo.marketing: the bundled API with its queue workers, the
 *                                Prisma migrations, and start.mjs, which migrates and then boots it
 *   dist-hostinger/enmo-web.zip  app.enmo.marketing: the standalone Next.js server, which also
 *                                proxies /v1/* and /files/* to the API
 *
 * Neither zip carries node_modules: Hostinger runs `npm install` on its own servers, so native
 * modules (sharp, argon2) arrive built for its Linux and each upload stays a few megabytes.
 *
 *   node scripts/hostinger-package.mjs               build, then package
 *   SKIP_BUILD=1 node scripts/hostinger-package.mjs  package the existing builds
 */
import { execFileSync } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "dist-hostinger");
const DEPLOY = path.join(ROOT, "deploy/hostinger");
/** The Chrome upload tool and hPanel are both happy well below this. */
const MAX_ZIP_BYTES = 10 * 1024 * 1024;

const run = (cmd, args, env = {}) =>
  execFileSync(cmd, args, { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env } });
const readJson = async (file) => JSON.parse(await readFile(path.join(ROOT, file), "utf8"));
const writeJson = (file, value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`);

/* ---------------- the build stamp ---------------- */

// Which build this is: both uploads carry it as build.json, the API reports it (Developer shows
// it and every server event is marked with it) and the web app has it built in, so a web and an
// API from two different builds can be told apart. Until this nothing said what was live.
const git = (...args) => {
  try {
    return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
};
const commit = git("rev-parse", "HEAD") || "unknown";
const dirty = git("status", "--porcelain") !== "";
const builtAt = new Date().toISOString();
const branchName = git("rev-parse", "--abbrev-ref", "HEAD");
const BUILD = {
  // With SKIP_BUILD the code being packaged was built earlier, maybe from another commit: the
  // stamp then says it is the commit of the packaging, not of the build.
  id: `${commit.slice(0, 7)}${dirty ? "-dirty" : ""}${process.env.SKIP_BUILD === "1" ? "-prebuilt" : ""}`,
  commit,
  // A detached checkout (CI) answers "HEAD", which is no branch.
  branch: branchName && branchName !== "HEAD" ? branchName : null,
  dirty,
  builtAt,
};

if (process.env.SKIP_BUILD !== "1") {
  run("pnpm", ["turbo", "run", "build", "--filter=@enmo/api..."]);
  // .env.production keeps NEXT_PUBLIC_API_URL=same-origin: the browser only talks to app.
  run("pnpm", ["--filter", "@enmo/web", "build"], {
    ENMO_WEB_TARGET: "node",
    NEXT_PUBLIC_ENMO_BUILD: BUILD.id,
  });
}

await rm(OUT, { recursive: true, force: true });

/* ---------------- API ---------------- */

const api = path.join(OUT, "api");
const apiPkg = await readJson("apps/api/package.json");
const dbPkg = await readJson("packages/db/package.json");
await cp(path.join(ROOT, "apps/api/dist"), path.join(api, "dist"), { recursive: true });
await cp(path.join(ROOT, "packages/db/prisma"), path.join(api, "prisma"), { recursive: true });
await cp(path.join(DEPLOY, "api-prisma.config.mjs"), path.join(api, "prisma.config.mjs"));
await cp(path.join(DEPLOY, "api-start.mjs"), path.join(api, "start.mjs"));
await cp(path.join(DEPLOY, "api-ffmpeg.mjs"), path.join(api, "ffmpeg.mjs"));
await cp(path.join(DEPLOY, "api-boot-report.mjs"), path.join(api, "boot-report.mjs"));
await writeJson(path.join(api, "build.json"), BUILD);
// The brand TTFs sharp sets overlay text in. The bundle finds them through @enmo/providers in the
// monorepo; without the workspace packages it looks in a fonts directory beside dist.
await cp(path.join(ROOT, "packages/providers/fonts"), path.join(api, "fonts"), { recursive: true });

// Workspace packages are bundled into dist. Remotion stays out: it is only loaded for
// VIDEO_ASSEMBLER=remotion, which needs Chromium and more memory than a web app has.
const apiDeps = Object.fromEntries(
  Object.entries(apiPkg.dependencies).filter(
    ([name, version]) => !version.startsWith("workspace:") && !name.startsWith("@remotion/"),
  ),
);
await writeJson(path.join(api, "package.json"), {
  name: "enmo-api",
  private: true,
  type: "module",
  engines: { node: ">=22.12.0" },
  scripts: { start: "node start.mjs" },
  dependencies: { ...apiDeps, prisma: dbPkg.devDependencies.prisma },
  // The binary is in the npm package, with no download at install; api-ffmpeg.mjs checks it runs.
  optionalDependencies: { "@ffmpeg-installer/linux-x64": "4.1.0" },
});

/* ---------------- web ---------------- */

const web = path.join(OUT, "web");
const webPkg = await readJson("apps/web/package.json");
const standalone = path.join(ROOT, "apps/web/.next/standalone/apps/web");
if (!existsSync(path.join(standalone, "server.js"))) {
  throw new Error("No standalone build: run `ENMO_WEB_TARGET=node pnpm --filter @enmo/web build`");
}
await mkdir(web, { recursive: true });
await cp(path.join(standalone, "server.js"), path.join(web, "server.js"));
await cp(path.join(standalone, ".next"), path.join(web, ".next"), { recursive: true });
await cp(path.join(ROOT, "apps/web/.next/static"), path.join(web, ".next/static"), {
  recursive: true,
});
if (existsSync(path.join(ROOT, "apps/web/public"))) {
  await cp(path.join(ROOT, "apps/web/public"), path.join(web, "public"), { recursive: true });
}
await cp(path.join(DEPLOY, "web-start.mjs"), path.join(web, "start.mjs"));
await writeJson(path.join(web, "build.json"), BUILD);
// The standalone server needs only Next and React at run time; everything else is in .next.
const pick = (...names) =>
  Object.fromEntries(names.map((name) => [name, webPkg.dependencies[name]]));
await writeJson(path.join(web, "package.json"), {
  name: "enmo-web",
  private: true,
  type: "module",
  engines: { node: ">=22.12.0" },
  scripts: { start: "node start.mjs" },
  dependencies: pick("next", "react", "react-dom"),
});

/* ---------------- zip ---------------- */

function hasCommand(name) {
  return (process.env.PATH ?? "").split(path.delimiter).some((dir) => {
    try {
      accessSync(path.join(dir, name), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

// `zip` where it exists; otherwise Python's zipfile module (WSL and bare containers ship python3
// but not zip). Both add the directory's contents, not the directory itself, so start.mjs sits at
// the root of the archive as Hostinger expects.
function zipDirectory(dir, zip) {
  if (hasCommand("zip")) {
    execFileSync("zip", ["-qrX", zip, ".", "-x", "*.DS_Store"], { cwd: dir });
  } else if (hasCommand("python3")) {
    execFileSync("python3", ["-m", "zipfile", "-c", zip, "."], { cwd: dir });
  } else {
    throw new Error(
      "neither zip nor python3 is installed; one of them is needed to write the uploads",
    );
  }
}

console.log(`build ${BUILD.id} (${BUILD.branch ?? "no branch"}), packaged ${BUILD.builtAt}`);
for (const name of ["api", "web"]) {
  const zip = path.join(OUT, `enmo-${name}.zip`);
  zipDirectory(path.join(OUT, name), zip);
  const { size } = await stat(zip);
  console.log(`${path.relative(ROOT, zip)}: ${(size / 1024 / 1024).toFixed(1)} MB`);
  if (size > MAX_ZIP_BYTES) throw new Error(`${zip} is over ${MAX_ZIP_BYTES / 1024 / 1024} MB`);
}
