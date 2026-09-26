#!/usr/bin/env bash
# Orchestrator-owned full verification (do not edit from agents).
cd /home/user/EnmoOs
scripts/services.sh up >/dev/null 2>&1 || { echo "SERVICES FAIL"; exit 1; }
eval "$(scripts/services.sh env)"
export PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers
LOG=/tmp/claude-0/-home-user-EnmoOs/ce423695-9f7c-59f9-899a-34090c18f425/scratchpad/orch-logs; mkdir -p $LOG
FAILED=0
step() { local name="$1"; shift; local t0=$(date +%s); if "$@" > "$LOG/$name.txt" 2>&1; then echo "PASS $name ($(( $(date +%s)-t0 ))s)"; else echo "FAIL $name ($(( $(date +%s)-t0 ))s)"; FAILED=1; fi; }
step install pnpm install --frozen-lockfile
step lint-typecheck pnpm turbo run lint typecheck --force
step format pnpm exec prettier --check .
step test pnpm turbo run test --force
step build pnpm turbo run build --force
step buildcf pnpm --filter @enmo/web build:cf
step smoke node scripts/smoke-api.mjs
step e2e pnpm --filter @enmo/web test:e2e
echo "DONE failed=$FAILED"
