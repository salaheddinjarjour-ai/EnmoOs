#!/usr/bin/env bash
# Rollback drill for the full experience (milestone 8). On two throwaway databases it builds:
#   before  production's schema: the trunk's migrations up to 0013_team_skills (with live's
#           0013_clip_transcript_provider, which sorts before it), plus 0016_team_tasks (the
#           partner's Tasks board);
#   after   the same, with this branch's own migrations on top, then rolled back newest first by
#           the statements in each migration's own "Rollback" header (0015_logo_ideas has none and
#           carries its two statements here);
# and compares their schemas (pg_dump --schema-only). The databases are dropped at the end.
#
# Usage: scripts/release/rollback-drill.sh <postgres URL without a database>
#   e.g. scripts/release/rollback-drill.sh postgresql://postgres@127.0.0.1:54329
# Never point it at a server holding real data: it creates and drops its own two databases only,
# but it is a drill, not a tool for a live database.
set -euo pipefail

SERVER=${1:?"a postgres URL without a database, e.g. postgresql://postgres@127.0.0.1:54329"}
cd "$(dirname "$0")/../.."
MIGRATIONS=packages/db/prisma/migrations
# The enum values these migrations add, which PostgreSQL can't drop again (0018's header says
# they stay): the only difference the rollback may leave, and exactly these.
ENUM_VALUES_LEFT=(ANSWER IMAGE INTENT MOVED STANDALONE)
LIVE_LAST=0013_team_skills
LIVE_EXTRA=(0016_team_tasks)
BRANCH=(
  0015_logo_ideas
  0016_client_onboarding
  0017_client_setup
  0018_conversations
  0019_design_workspaces
  0020_design_artifacts
  0021_schedule_proposals
  0022_system_health
)
ROLLBACK_0015_LOGO_IDEAS='DROP TABLE "LogoIdea"; DROP TABLE "LogoSet";'
STAMP=$(date +%s)
BEFORE=enmo_drill_before_$STAMP
AFTER=enmo_drill_after_$STAMP
WORK=$(mktemp -d)

cleanup() {
  for db in "$BEFORE" "$AFTER"; do
    psql "$SERVER/postgres" -qc "DROP DATABASE IF EXISTS $db WITH (FORCE)" >/dev/null 2>&1 || true
  done
  rm -rf "$WORK"
}
trap cleanup EXIT

apply() { psql "$SERVER/$1" -q -v ON_ERROR_STOP=1 -f "$2" >/dev/null; }

# The statements of a migration's "Rollback" header: the indented comment lines after it, or the
# statements on the "Rollback:" line itself. Prose in the header (one space after --) is skipped.
rollback_sql() {
  awk '
    !/^--/ { exit }
    /Rollback/ {
      on = 1
      if (match($0, /Rollback:[[:space:]]*[A-Z]/)) print substr($0, RSTART + 9)
      next
    }
    on && /^--   / { sub(/^--/, ""); print }
  ' "$1"
}

live_migrations() {
  for dir in "$MIGRATIONS"/*/; do
    name=$(basename "$dir")
    if [[ "$name" < "$LIVE_LAST" || "$name" == "$LIVE_LAST" ]]; then echo "$name"; fi
  done
  printf '%s\n' "${LIVE_EXTRA[@]}"
}

for db in "$BEFORE" "$AFTER"; do psql "$SERVER/postgres" -qc "CREATE DATABASE $db" >/dev/null; done

echo "Building production's schema in both databases"
while read -r name; do
  apply "$BEFORE" "$MIGRATIONS/$name/migration.sql"
  apply "$AFTER" "$MIGRATIONS/$name/migration.sql"
done < <(live_migrations | sort)

echo "Applying this branch's migrations to the second"
for name in "${BRANCH[@]}"; do apply "$AFTER" "$MIGRATIONS/$name/migration.sql"; done

echo "Rolling them back, newest first, by their own headers"
for ((index = ${#BRANCH[@]} - 1; index >= 0; index--)); do
  name=${BRANCH[$index]}
  if [[ "$name" == 0015_logo_ideas ]]; then
    printf '%s\n' "$ROLLBACK_0015_LOGO_IDEAS" > "$WORK/$name.sql"
  else
    rollback_sql "$MIGRATIONS/$name/migration.sql" > "$WORK/$name.sql"
  fi
  if [[ ! -s "$WORK/$name.sql" ]]; then echo "no rollback statements found for $name" >&2; exit 1; fi
  apply "$AFTER" "$WORK/$name.sql"
  echo "  rolled back $name ($(grep -o ';' "$WORK/$name.sql" | wc -l) statements)"
done

# pg_dump's \restrict lines carry a random key on every dump: not part of the schema.
dump() {
  pg_dump --schema-only --no-owner --no-privileges "$SERVER/$1" |
    grep -vE '^(--|SET |SELECT pg_catalog|\\restrict|\\unrestrict)' | sed '/^$/d'
}
dump "$BEFORE" > "$WORK/before.sql"
dump "$AFTER" > "$WORK/after.sql"
if diff -u "$WORK/before.sql" "$WORK/after.sql" > "$WORK/schema.diff"; then
  echo "Schemas match: rolling this branch back leaves the trunk's schema exactly."
  exit 0
fi
# Every line that differs must be an enum value (a value added, or the value before it gaining
# its comma), and the values added must be exactly ENUM_VALUES_LEFT.
changed=$(grep -E '^[+-]' "$WORK/schema.diff" | grep -vE '^(\+\+\+|---)' || true)
others=$(grep -vE "^[+-]    '[A-Z_]+',?$" <<< "$changed" || true)
added=$(grep -oE "^\+    '[A-Z_]+'" <<< "$changed" | grep -oE "[A-Z_]+" | sort || true)
removed=$(grep -oE "^-    '[A-Z_]+'" <<< "$changed" | grep -oE "[A-Z_]+" | sort || true)
left=$(comm -23 <(printf '%s\n' "$added") <(printf '%s\n' "$removed") | sed '/^$/d')
expected=$(printf '%s\n' "${ENUM_VALUES_LEFT[@]}" | sort)
if [[ -z "$others" && "$left" == "$expected" ]]; then
  echo "Schemas match, except the enum values PostgreSQL can't drop (the headers say they stay):"
  sed 's/^/  /' <<< "$left"
  exit 0
fi
echo "Schemas differ after the rollback:"
cat "$WORK/schema.diff"
exit 2
