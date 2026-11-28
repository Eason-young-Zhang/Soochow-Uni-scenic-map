#!/usr/bin/env bash
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOGDIR="$ROOT/deploy/logs"
echo "== health =="; curl -s -m 5 http://127.0.0.1:3300/api/health || echo "server not reachable"
echo; echo "== processes =="
for name in server tunnel; do
  PIDFILE="$LOGDIR/$name.pid"
  if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then echo "$name: running (pid $(cat "$PIDFILE"))"; else echo "$name: not running"; fi
done
echo "== tunnel url =="; cat "$ROOT/deploy/tunnel-url.txt" 2>/dev/null || echo "(none)"
