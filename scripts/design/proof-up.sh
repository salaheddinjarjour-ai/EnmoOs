#!/usr/bin/env bash
# Starts (or stops) the Milestone 0 proof harness: ENMO's design gateway on 7462 in front of the
# pinned OpenDesign daemon (7461), and a stand-in EnmoLab page on 7463. Test token only.
# Usage: proof-up.sh [start|stop]
set -u
DIR="$HOME/od-pin/proof"
PIDFILE="$DIR/proof.pid"
mkdir -p "$DIR" /tmp/od-proof
if [ "${1:-start}" = "stop" ]; then
  [ -f "$PIDFILE" ] && kill -TERM "$(cat "$PIDFILE")" 2>/dev/null
  rm -f "$PIDFILE"; echo stopped; exit 0
fi
[ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null && { echo "already running"; exit 0; }
[ -f "$DIR/token" ] || openssl rand -hex 16 > "$DIR/token"
cd "$(dirname "$0")/../../apps/api" || exit 1
PROOF_TOKEN="$(cat "$DIR/token")" setsid nohup pnpm exec tsx src/scripts/design-proof.ts > "$DIR/proof.log" 2>&1 < /dev/null &
echo $! > "$PIDFILE"
for i in $(seq 1 30); do
  curl -s -o /dev/null -m 2 http://localhost:7463/ && break
  sleep 1
done
tail -3 "$DIR/proof.log" | cut -c1-160
curl -s -o /dev/null -m 3 -w 'gateway without session: %{http_code}\n' http://localhost:7462/
