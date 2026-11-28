#!/usr/bin/env bash
# 启动苏大版服务（本机 3300 端口，日志/pid 在 deploy/logs/）
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOGDIR="$ROOT/deploy/logs"; mkdir -p "$LOGDIR"
PIDFILE="$LOGDIR/server.pid"
if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
  echo "server already running (pid $(cat "$PIDFILE"))"; exit 0
fi
cd "$ROOT/server"
nohup /usr/local/bin/node src/app.js >> "$LOGDIR/server.log" 2>&1 &
echo $! > "$PIDFILE"
for i in $(seq 1 15); do
  if curl -sf -m 3 http://127.0.0.1:3300/api/health >/dev/null 2>&1; then
    echo "server OK: http://127.0.0.1:3300 (pid $(cat "$PIDFILE"))"; exit 0
  fi
  sleep 1
done
echo "server failed to start; last log lines:"; tail -30 "$LOGDIR/server.log"; exit 1
