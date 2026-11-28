#!/usr/bin/env bash
# 重启服务与隧道（会生成新的临时链接）
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
bash "$ROOT/deploy/stop.sh"
bash "$ROOT/deploy/start-server.sh"
bash "$ROOT/deploy/start-tunnel.sh"
