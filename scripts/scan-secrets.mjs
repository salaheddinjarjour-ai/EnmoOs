#!/usr/bin/env node
// @ts-check
/*
 * Fails when a file that must never be committed is tracked, or when a tracked file carries
 * something shaped like a credential. It catches what review does not: a generated helper page
 * left in the tree, a key pasted into a fixture, an env file copied under a new name.
 *
 *   node scripts/scan-secrets.mjs             # scan the tracked tree
 *   node scripts/scan-secrets.mjs --self-test # prove the rules fire, and that a clean tree passes
 *
 * Two layers, because they fail differently and should be trusted differently.
 *
 * Path rules are reliable: a filename either matches or it does not. They exist because
 * apps/web/public/dev-login.html -- a generated page holding the seed admin's password -- was
 * kept out of this repository on 2026-11-01 only by its author remembering to delete it before
 * committing. The .gitignore entries stop such a file being staged; these rules stop it being
 * committed if an ignore is ever bypassed with `git add -f`.
 *
 * Content rules are best effort: they match key shapes that have little else they could be, so
 * they stay quiet, but a password typed into arbitrary HTML has no shape and will not be caught.
 * A pass does not mean "no secrets", it means "none of the known shapes".
 *
 * Only files git tracks are read, so local scratch files and ignored build output cost nothing.
 * Exit code 0 when nothing is found, 1 otherwise.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";

/** Tracked paths that must never exist. The reliable layer. */
const PATH_RULES = [
  { re: /(^|\/)dev-login[^/]*\.html$/i, why: "generated dev sign-in page; it carries a password" },
  { re: /(^|\/)[^/]*admin-pass[^/]*$/i, why: "looks like a stored admin password" },
  {
    re: /(^|\/)\.env$|(^|\/)\.env\.local$|\.env\.[^/]*\.local$/,
    why: "env file; only .env.example belongs here",
  },
  { re: /(^|\/)\.dev\.vars/, why: "wrangler local secrets" },
  { re: /(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/, why: "private ssh key" },
  { re: /\.(pem|p12|pfx|keystore|jks)$/i, why: "key or certificate store" },
];

/** Credential shapes in file contents. The best-effort layer. */
const CONTENT_RULES = [
  { re: /AKIA[0-9A-Z]{16}/, why: "AWS access key id" },
  { re: /\bgh[pousr]_[A-Za-z0-9]{36,}/, why: "GitHub token" },
  { re: /\bsk-ant-[A-Za-z0-9_-]{24,}/, why: "Anthropic API key" },
  {
    re: /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/,
    why: "private key block",
    /*
     * The header alone is not enough. apps/api/test/integration/integrations.test.ts carries a
     * fake Google service account whose "key" is a header plus eight characters, and flagging
     * that would have taught everyone to ignore this scan. Require a body long enough to be
     * real: an RSA 2048 key base64-encodes to well over a thousand characters.
     */
    confirm: (/** @type {string} */ text) =>
      /[A-Za-z0-9+/=]{100,}/.test(text.split(/-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/)[1] ?? ""),
  },
];

/*
 * This file quotes every pattern above, so scanning it would match it. Excluded from the content
 * layer only -- the path layer still applies to it.
 */
const CONTENT_SCAN_EXCLUDES = new Set(["scripts/scan-secrets.mjs"]);

/** Files larger than this are almost certainly assets rather than text worth scanning. */
const MAX_BYTES = 512 * 1024;

/**
 * @param {string} cwd
 * @returns {string[]}
 */
function trackedFiles(cwd) {
  const out = execFileSync("git", ["ls-files", "-z"], { cwd, encoding: "utf8" });
  return out.split("\0").filter((p) => p.length > 0);
}

/**
 * @param {{ cwd: string }} options
 * @returns {{ path: string, why: string, layer: "path" | "content" }[]}
 */
export function scan({ cwd }) {
  /** @type {{ path: string, why: string, layer: "path" | "content" }[]} */
  const findings = [];
  for (const path of trackedFiles(cwd)) {
    for (const rule of PATH_RULES) {
      if (rule.re.test(path)) findings.push({ path, why: rule.why, layer: "path" });
    }
    if (CONTENT_SCAN_EXCLUDES.has(path)) continue;
    const full = join(cwd, path);
    let text;
    try {
      if (statSync(full).size > MAX_BYTES) continue;
      text = readFileSync(full, "utf8");
    } catch {
      continue;
    }
    if (text.includes("\0")) continue;
    for (const rule of CONTENT_RULES) {
      if (!rule.re.test(text)) continue;
      if ("confirm" in rule && !rule.confirm(text)) continue;
      findings.push({ path, why: rule.why, layer: "content" });
    }
  }
  return findings;
}

/**
 * @param {Record<string, string>} files
 * @returns {string}
 */
function fixtureRepo(files) {
  const dir = mkdtempSync(join(tmpdir(), "enmo-scan-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  execFileSync("git", ["add", "-A", "-f"], { cwd: dir });
  return dir;
}

function selfTest() {
  /** @type {{ name: string, files: Record<string, string>, expect: number }[]} */
  const cases = [
    { name: "clean tree", files: { "README.md": "# ok\n" }, expect: 0 },
    {
      name: "the dev sign-in page",
      files: { "apps/web/public/dev-login.html": "<input value='hunter2'>\n" },
      expect: 1,
    },
    { name: "a stored admin password", files: { ".enmo/editor-admin-pass": "x\n" }, expect: 1 },
    { name: "an env file", files: { ".env": "DATABASE_URL=postgres://x\n" }, expect: 1 },
    { name: "an env example is fine", files: { ".env.example": "DATABASE_URL=\n" }, expect: 0 },
    {
      name: "an aws key in a fixture",
      files: { "t.json": '{"k":"AKIAIOSFODNN7EXAMPLE"}\n' },
      expect: 1,
    },
    {
      name: "a private key with a real-length body",
      files: { "k.txt": "-----BEGIN RSA PRIVATE KEY-----\n" + "A".repeat(1600) },
      expect: 1,
    },
    {
      name: "a fake service-account key is not flagged",
      files: { "t.ts": '{"private_key":"-----BEGIN PRIVATE KEY-----sa-key-e5d3a8"}' },
      expect: 0,
    },
    { name: "a private ssh key by name", files: { "deploy/id_ed25519": "x\n" }, expect: 1 },
  ];
  let failed = 0;
  for (const c of cases) {
    const dir = fixtureRepo(c.files);
    try {
      const got = scan({ cwd: dir }).length;
      const ok = got === c.expect;
      if (!ok) failed += 1;
      console.log(`  ${ok ? "ok" : "FAILED"}  ${c.name}: expected ${c.expect}, got ${got}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  if (failed > 0) {
    console.error(`\n${failed} self-test case(s) failed.`);
    process.exit(1);
  }
  console.log(`\nSecret-scan self-test passed (${cases.length} cases).`);
}

function main() {
  if (process.argv.includes("--self-test")) {
    selfTest();
    return;
  }
  const findings = scan({ cwd: process.cwd() });
  if (findings.length > 0) {
    console.error("Secret scan found files that must not be committed:\n");
    for (const f of findings) console.error(`  ${f.path}\n      ${f.layer}: ${f.why}`);
    console.error(
      "\nRemove the file and rotate anything it exposed. If this is a false positive, narrow the" +
        " rule in scripts/scan-secrets.mjs rather than deleting it.",
    );
    process.exit(1);
  }
  console.log("Secret scan passed (known credential shapes and forbidden paths).");
}

main();
