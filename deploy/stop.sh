#!/usr/bin/env bash
# 停止服务与隧道（不会删除数据）
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOGDIR="$ROOT/deploy/logs"
for name in tunnel server; do
  PIDFILE="$LOGDIR/$name.pid"
  if [ -f "$PIDFILE" ]; then
    PID="$(cat "$PIDFILE")"
    if kill -0 "$PID" 2>/dev/null; then kill "$PID" 2>/dev/null || true; echo "stopped $name (pid $PID)"; fi
    rm -f "$PIDFILE"
  fi
done
pkill -f 'cloudflared tunnel --url http://127.0.0.1:3300' 2>/dev/null || true
echo "done."
