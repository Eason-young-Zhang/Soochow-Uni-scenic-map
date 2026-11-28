#!/usr/bin/env bash
# 启动 Cloudflare 临时隧道（trycloudflare），URL 写入 deploy/tunnel-url.txt
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOGDIR="$ROOT/deploy/logs"; mkdir -p "$LOGDIR"
PIDFILE="$LOGDIR/tunnel.pid"
CF="/opt/homebrew/bin/cloudflared"
if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
  echo "tunnel already running (pid $(cat "$PIDFILE"))"; exit 0
fi
if ! curl -sf -m 3 http://127.0.0.1:3300/api/health >/dev/null 2>&1; then
  echo "server is not running; start it first: bash deploy/start-server.sh"; exit 1
fi
: > "$LOGDIR/tunnel.log"
nohup "$CF" tunnel --url http://127.0.0.1:3300 --no-autoupdate --protocol http2 >> "$LOGDIR/tunnel.log" 2>&1 &
echo $! > "$PIDFILE"
for i in $(seq 1 30); do
  URL=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOGDIR/tunnel.log" | head -1 || true)
  if [ -n "$URL" ]; then
    echo "$URL" > "$ROOT/deploy/tunnel-url.txt"
    echo "PUBLIC URL: $URL"
    for j in $(seq 1 15); do
      if curl -sf -m 5 "$URL/api/health" >/dev/null 2>&1; then
        echo "  public health OK: $URL/api/health"
        exit 0
      fi
      sleep 2
    done
    echo "  WARN: tunnel URL created but public health not ready yet; retry in ~10s: $URL"
    exit 0
  fi
  sleep 2
done
echo "tunnel failed to start; last log lines:"; tail -30 "$LOGDIR/tunnel.log"; exit 1
