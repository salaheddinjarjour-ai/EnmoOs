export const meta = {
  name: "enmo-phase",
  description:
    "Build one ENMO OS roadmap phase: contracts/wiring → parallel units → integration → adversarial review + fix loop",
  whenToUse: "Per-phase build of the ENMO OS monorepo, driven by docs/DESIGN.md",
  phases: [
    { title: "Contracts", detail: "Step A: shared files, deps, stubs (sequential)" },
    { title: "Units", detail: "Step B: parallel units on disjoint files" },
    { title: "Integrate", detail: "Step C: full suite + exit-criteria tests" },
    { title: "Review", detail: "Step D: 3-lens adversarial review" },
    { title: "Verify", detail: "Skeptic check per finding" },
    { title: "Fix", detail: "Fix confirmed findings, re-run suite" },
  ],
};

const P = args;
const COMMON = `
You are working on ENMO OS, a greenfield pnpm/turbo monorepo at /home/user/EnmoOs (git branch claude/new-session-cwfhi7).
Current job: Phase ${P.phase} — ${P.name}. Phase exit criteria: ${P.exit}

Ground rules:
- Source of truth: docs/DESIGN.md (engineering design; read the sections relevant to your job, including §J pins and §I file ownership) and docs/MASTER_PLAN.md (product spec). Follow them; if you must deviate (e.g. a library API differs from what the design assumed), choose the closest faithful option and report it in your output.
- NEVER edit or delete orchestrator files in the scratchpad (orchestrator-verify.sh, enmo-phase.js); use your own filenames for scratch scripts.
- NEVER run git commit/push/stash/reset/checkout/clean/restore. The orchestrator commits. Other agents may be editing other files in this same working tree right now: never delete, revert or reformat files you do not own.
- Tooling: Node 22, pnpm 10.33 (pnpm only). Local services: \`scripts/services.sh up\` (Postgres :54329, Redis :63799) and \`eval "$(scripts/services.sh env)"\` once that script exists. Playwright uses PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers — never run \`playwright install\`. No ffmpeg.
- No external credentials exist. Everything must run with LLM_PROVIDER=mock, VISUAL_PROVIDER=mock, PUBLISH_MODE=dry-run. Never read or rely on the environment's ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN / ANTHROPIC_API_KEY.
- Code quality: TypeScript strict, ESM, small cohesive modules, zod at boundaries, comments only where they explain *why*. Nothing in this phase's scope may be left as a TODO/stub unless the design says a later phase fills it.
- Your final answer is the structured output only.
`;

const STEP_A_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    filesTouched: { type: "array", items: { type: "string" } },
    checks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          command: { type: "string" },
          passed: { type: "boolean" },
          note: { type: "string" },
        },
        required: ["command", "passed", "note"],
      },
    },
    deviations: { type: "array", items: { type: "string" } },
    notesForUnits: { type: "string" },
  },
  required: ["summary", "filesTouched", "checks", "deviations", "notesForUnits"],
};
const UNIT_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    filesTouched: { type: "array", items: { type: "string" } },
    testsRun: {
      type: "array",
      items: {
        type: "object",
        properties: {
          command: { type: "string" },
          passed: { type: "boolean" },
          note: { type: "string" },
        },
        required: ["command", "passed", "note"],
      },
    },
    deviations: { type: "array", items: { type: "string" } },
    needsFromIntegration: { type: "array", items: { type: "string" } },
  },
  required: ["summary", "filesTouched", "testsRun", "deviations", "needsFromIntegration"],
};
const INTEGRATION_SCHEMA = {
  type: "object",
  properties: {
    allGreen: { type: "boolean" },
    results: {
      type: "array",
      items: {
        type: "object",
        properties: {
          command: { type: "string" },
          passed: { type: "boolean" },
          note: { type: "string" },
        },
        required: ["command", "passed", "note"],
      },
    },
    exitCriteriaEvidence: { type: "string" },
    fixesMade: { type: "array", items: { type: "string" } },
    remainingIssues: { type: "array", items: { type: "string" } },
  },
  required: ["allGreen", "results", "exitCriteriaEvidence", "fixesMade", "remainingIssues"],
};
const FINDINGS_SCHEMA = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          severity: { type: "string", enum: ["critical", "high", "medium", "low"] },
          file: { type: "string" },
          line: { type: "integer" },
          title: { type: "string" },
          detail: { type: "string" },
          suggestedFix: { type: "string" },
        },
        required: ["severity", "file", "line", "title", "detail", "suggestedFix"],
      },
    },
  },
  required: ["findings"],
};
const VERDICT_SCHEMA = {
  type: "object",
  properties: {
    isReal: { type: "boolean" },
    severity: { type: "string", enum: ["critical", "high", "medium", "low"] },
    reason: { type: "string" },
  },
  required: ["isReal", "severity", "reason"],
};
const FIX_SCHEMA = {
  type: "object",
  properties: {
    fixed: { type: "array", items: { type: "string" } },
    notFixed: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string" }, reason: { type: "string" } },
        required: ["id", "reason"],
      },
    },
    suiteGreen: { type: "boolean" },
    results: {
      type: "array",
      items: {
        type: "object",
        properties: {
          command: { type: "string" },
          passed: { type: "boolean" },
          note: { type: "string" },
        },
        required: ["command", "passed", "note"],
      },
    },
  },
  required: ["fixed", "notFixed", "suiteGreen", "results"],
};

const FULL_SUITE = `
Full verification suite (run all, from repo root, services up, env from scripts/services.sh env):
1. pnpm install --frozen-lockfile (must be a no-op; if the lockfile is stale run pnpm install and report it)
2. pnpm turbo run lint typecheck
3. pnpm turbo run test   (unit + integration + pipeline e2e for every package)
4. pnpm turbo run build
5. pnpm --filter @enmo/web build:cf
6. node scripts/smoke-api.mjs
7. Playwright: pnpm --filter @enmo/web test:e2e (all specs e2e/phase1..phase${P.phase})
`;

// ---------------- Step A ----------------
phase("Contracts");
const stepA = [];
for (let i = 0; i < P.stepA.length; i++) {
  const prev = stepA.length
    ? `\nPrevious Step A agent(s) reported:\n${JSON.stringify(stepA, null, 1).slice(0, 20000)}\n`
    : "";
  const r = await agent(
    `${COMMON}\nYou are Step A${P.stepA.length > 1 ? ` part ${i + 1}/${P.stepA.length}` : ""} (contracts & wiring, sequential). You OWN every shared file for this phase (Prisma schema/migrations, packages/shared exports, all package.json deps + pnpm install/lockfile, route & job registries, deps.ts, config.ts, .env.example files, web Sidebar/nav). Create compiling stubs for everything the parallel units will fill so they never need to touch shared files.${prev}\n\nYOUR TASK:\n${P.stepA[i]}`,
    { label: `A${i + 1}: contracts`, phase: "Contracts", schema: STEP_A_SCHEMA },
  );
  stepA.push(r);
  log(`Step A${i + 1} done: ${r ? r.summary.slice(0, 160) : "FAILED"}`);
}
const aNotes = stepA
  .filter(Boolean)
  .map((r) => r.notesForUnits)
  .join("\n");

// ---------------- Step B ----------------
phase("Units");
const dbName = (k) => k.toLowerCase().replace(/[^a-z0-9]+/g, "_");
const units = await parallel(
  P.units.map(
    (u) => () =>
      agent(
        `${COMMON}\nYou are parallel unit ${u.key} of Phase ${P.phase}. Another unit runs concurrently in the same tree.\nRules for units: edit ONLY the files your unit owns (see below and docs/DESIGN.md §I). Do NOT edit package.json files, the lockfile, prisma schema/migrations, packages/shared/src/index.ts, apps/api/src/routes/index.ts, apps/api/src/jobs/registry.ts, apps/api/src/deps.ts, config.ts or the web Sidebar — Step A already stubbed what you need; if something is genuinely missing, work around it locally and list it in needsFromIntegration. Do NOT run pnpm install, prisma migrate, or full-repo builds. Run only your own package's typecheck and tests. For DB-backed tests use your own database so you don't collide with the other unit: \`scripts/services.sh createdb enmo_test_${dbName(u.key)}\` then run tests with DATABASE_URL pointing at it (and a unique BULLMQ_PREFIX=test_${dbName(u.key)} if Redis is used).\n\nStep A notes for units:\n${aNotes.slice(0, 14000)}\n\nYOUR UNIT (${u.key}):\n${u.prompt}`,
        { label: `${u.key}`, phase: "Units", schema: UNIT_SCHEMA },
      ),
  ),
);
units.forEach((u, i) => log(`${P.units[i].key}: ${u ? u.summary.slice(0, 140) : "FAILED"}`));

// ---------------- Step C ----------------
phase("Integrate");
let integration = null;
for (let round = 1; round <= 3; round++) {
  integration = await agent(
    `${COMMON}\nYou are Step C (integration), round ${round}. All units are finished; you may now edit ANY file (including shared ones) to make the phase whole.\n\nUnit reports:\n${JSON.stringify(
      units.map((u, i) => ({
        unit: P.units[i].key,
        ...(u || { summary: "UNIT AGENT FAILED — inspect its files and finish the work" }),
      })),
      null,
      1,
    ).slice(
      0,
      60000,
    )}\n${integration ? `\nPrevious integration round reported:\n${JSON.stringify(integration, null, 1).slice(0, 6000)}\n` : ""}\nTASKS:\n1. Resolve every needsFromIntegration item and every seam between units (registries, deps wiring, shared exports, nav).\n2. Make sure the phase exit-criteria tests exist, are meaningful, and pass: ${P.exitChecks}\n3. Run the ${FULL_SUITE}\nFix every failure at its root cause (never skip, delete or weaken a test to get green). Re-run until everything passes.\n4. Update README.md "Status" section for Phase ${P.phase} (what works, what is mocked).\nReport allGreen=true only if every suite step passed in your final run.`,
    { label: `C: integrate r${round}`, phase: "Integrate", schema: INTEGRATION_SCHEMA },
  );
  log(`Integration r${round}: allGreen=${integration && integration.allGreen}`);
  if (integration && integration.allGreen) break;
}

// ---------------- Step D: review → verify → fix, loop until dry ----------------
const LENSES = [
  {
    key: "spec",
    prompt: `SPEC CONFORMANCE lens. Compare what Phase ${P.phase} built against docs/MASTER_PLAN.md and docs/DESIGN.md (this phase's scope, plus anything earlier phases rely on). Look for: missing features or screens, contract/schema deviations, behaviour that contradicts the spec (human-approval always, one consolidated question, logged approve-all, banned words, RBAC roles, design tokens: Enmo Green is action-only, fonts, status pills, agent signatures, empty states), and exit criteria that are not actually met.`,
  },
  {
    key: "correctness",
    prompt: `CORRECTNESS & SECURITY lens. Hunt real bugs: logic errors, race conditions, non-idempotent jobs, transaction gaps, unhandled promise rejections, RBAC holes (check every route's capability), session/cookie flags, CSRF/Origin check, token encryption, secrets in logs or API responses, injection, unsafe file paths, timezone bugs, broken error handling, resource leaks (Redis/PG connections, SSE listeners).`,
  },
  {
    key: "tests",
    prompt: `TEST ADEQUACY lens. Do the tests genuinely prove the Phase ${P.phase} exit criteria (${P.exit})? Find tests that pass trivially, assert too little, depend on timing/ordering (flaky), mock away the thing under test, or leave critical paths (auth, RBAC, approvals, state transitions, contracts) untested. Also run the suite yourself and report anything flaky or failing.`,
  },
];
const seen = new Set();
const reviewRounds = [];
let lastFix = null;
for (let round = 1; round <= 3; round++) {
  phase("Review");
  const found = (
    await parallel(
      LENSES.map(
        (l) => () =>
          agent(
            `${COMMON}\nYou are an adversarial reviewer (read-mostly: do NOT edit files). ${l.prompt}\nScope: what Phase ${P.phase} added or changed (\`git status\`, \`git diff HEAD\` and untracked files; earlier phases are committed), plus anything earlier phases got wrong that this phase depends on.\nReport only concrete, actionable findings with file + line. Skip pure style nits. Severity: critical/high = wrong behaviour, security hole or unmet exit criterion; medium = real bug in a less central path or a clear spec gap; low = minor.`,
            { label: `review:${l.key} r${round}`, phase: "Review", schema: FINDINGS_SCHEMA },
          ),
      ),
    )
  )
    .filter(Boolean)
    .flatMap((r) => r.findings);
  const fresh = [];
  for (const f of found) {
    const k = `${f.file}::${f.title}`.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    fresh.push(f);
  }
  const serious = fresh.filter((f) => f.severity !== "low");
  const lows = fresh.filter((f) => f.severity === "low");
  log(
    `Review r${round}: ${found.length} findings, ${fresh.length} new, ${serious.length} to verify, ${lows.length} low (passed to fixer as optional)`,
  );
  if (!serious.length && !lows.length) {
    reviewRounds.push({ round, confirmed: [], lows: [] });
    break;
  }

  phase("Verify");
  const verified = await pipeline(serious, (f) =>
    agent(
      `${COMMON}\nYou are a skeptical verifier. Do NOT edit files. A reviewer claims:\n${JSON.stringify(f, null, 1)}\nRead the actual code (and run a targeted test or script if that settles it). Try to REFUTE the claim. isReal=true only if you can point to concrete code proving the problem exists and matters for this phase. If uncertain, isReal=false. Re-grade severity if needed.`,
      {
        label: `verify:${f.file.split("/").pop()}`,
        phase: "Verify",
        schema: VERDICT_SCHEMA,
        effort: "medium",
      },
    ).then((v) => ({ ...f, verdict: v })),
  );
  const confirmed = verified.filter(Boolean).filter((f) => f.verdict && f.verdict.isReal);
  log(`Verify r${round}: ${confirmed.length}/${serious.length} confirmed`);
  reviewRounds.push({
    round,
    confirmed: confirmed.map((f) => ({
      severity: f.verdict.severity,
      file: f.file,
      title: f.title,
    })),
    lows: lows.map((f) => ({ file: f.file, title: f.title })),
  });
  if (!confirmed.length && !lows.length) break;

  phase("Fix");
  const items = [
    ...confirmed.map((f, i) => ({ id: `F${round}.${i + 1}`, required: true, ...f })),
    ...lows.map((f, i) => ({ id: `L${round}.${i + 1}`, required: false, ...f })),
  ];
  lastFix = await agent(
    `${COMMON}\nYou are the fixer. You may edit any file. Fix every REQUIRED item below at its root cause, adding or strengthening tests that would have caught it. For optional (required=false) low-severity items: fix only if plainly correct and cheap; otherwise list them in notFixed with a reason.\n\nITEMS:\n${JSON.stringify(items, null, 1).slice(0, 24000)}\n\nThen run the ${FULL_SUITE}\nand make it fully green (never skip, delete or weaken tests). suiteGreen=true only if every step passed in your final run.`,
    { label: `fix r${round}`, phase: "Fix", schema: FIX_SCHEMA },
  );
  log(
    `Fix r${round}: fixed ${lastFix ? lastFix.fixed.length : 0}, suiteGreen=${lastFix && lastFix.suiteGreen}`,
  );
  if (!confirmed.length) break;
}

return {
  phase: P.phase,
  stepA: stepA.map((r) => r && { summary: r.summary, deviations: r.deviations, checks: r.checks }),
  units: units.map(
    (u, i) => u && { unit: P.units[i].key, summary: u.summary, deviations: u.deviations },
  ),
  integration,
  reviewRounds,
  lastFix,
};
