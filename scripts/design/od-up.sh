#!/usr/bin/env bash
# Starts the pinned OpenDesign daemon (v0.27.0, ~/od-pin/build) for local ENMO work.
#   - bound to 127.0.0.1 only, on OD_PORT (default 7461)
#   - its own HOME and data directory under ~/od-pin, so it never reads this machine's real agent
#     sign-ins, and a PATH with nothing but Node and the base system, so it finds no codex or claude
#     binary to run on the owner's account
#   - no provider keys, no telemetry keys
# Usage: od-up.sh [start|stop|status]
set -u
ROOT="$HOME/od-pin"
PORT="${OD_PORT:-7461}"
PIDFILE="$ROOT/daemon.pid"
LOG="$ROOT/daemon.log"

running() { [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }

case "${1:-start}" in
  stop)
    if running; then kill -TERM "$(cat "$PIDFILE")"; sleep 2; fi
    rm -f "$PIDFILE"; echo "stopped"; exit 0 ;;
  status)
    if running; then echo "running pid $(cat "$PIDFILE") port $PORT"; else echo "not running"; fi
    exit 0 ;;
esac

if running; then echo "already running pid $(cat "$PIDFILE")"; exit 0; fi
mkdir -p "$ROOT/home" "$ROOT/data"
cd "$ROOT/build" || exit 1
env -i \
  HOME="$ROOT/home" \
  PATH="$ROOT/node24/bin:/usr/bin:/bin" \
  LANG=C.UTF-8 \
  NODE_ENV=production \
  NODE_OPTIONS=--max-old-space-size=384 \
  OD_BIND_HOST=127.0.0.1 \
  OD_PORT="$PORT" \
  OD_DATA_DIR="$ROOT/data" \
  OD_AGENT_HOME="$ROOT/home" \
  setsid nohup "$ROOT/node24/bin/node" apps/daemon/dist/cli.js --no-open > "$LOG" 2>&1 < /dev/null &
echo $! > "$PIDFILE"
for i in $(seq 1 40); do
  code=$(curl -s -o /dev/null -m 2 -w '%{http_code}' "http://127.0.0.1:$PORT/api/health" || true)
  [ "$code" = "200" ] && break
  sleep 1
done
echo "health $code pid $(cat "$PIDFILE") port $PORT"
tail -5 "$LOG" | cut -c1-200
