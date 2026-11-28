#!/usr/bin/env bash
# 公开快照推送前门禁：检查个人路径 / 真实照片 / 凭据 / 必需文件
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
fail=0
say() { printf '%s\n' "$*"; }
check_empty() { # name, command
  local name="$1"; shift
  local out; out="$("$@" 2>/dev/null)" || true
  if [ -n "$out" ]; then say "FAIL: $name"; printf '%s\n' "$out" | head -20; fail=1; else say "OK: $name"; fi
}
check_present() { [ -e "$1" ] && say "OK: $1" || { say "FAIL: missing $1"; fail=1; }; }

say "== 1. 个人路径/内网 IP =="
check_empty "tracked files with personal paths" bash -c "git grep -lE '/Users/[^/ ]+|192\\.168\\.[0-9]+\\.[0-9]+|%LOCALAPPDATA%' -- . ':!deploy/audit-snapshot.sh' || true"

say "== 2. 真实照片/素材 =="
check_empty "TestPic tracked" bash -c "git ls-files TestPic || true"
check_empty "QR&Logo tracked" bash -c "git ls-files 'QR&Logo' || true"
check_empty "poster source tracked" bash -c "git ls-files 'data/suda/source' || true"

say "== 3. 凭据/私有交接/运行数据 =="
check_empty "env/db/uploads/logs tracked" bash -c "git ls-files | grep -E '(^|/)\\.env$|(^|/)(app\\.db|uploads/|logs/|LOCAL-CREDENTIALS|AGENT_SYNC)' || true"
check_empty "handoff tracked" bash -c "git ls-files HANDOFF_FROM_DSH.md miniprogram/docs/CODEX_MINIPROGRAM_HANDOFF.md TASK_STATUS.md || true"

say "== 4. 大文件（>1MB）=="
big=$(git ls-files | while read -r f; do s=$(stat -f '%z' "$f" 2>/dev/null || echo 0); [ "$s" -gt 1048576 ] && echo "$s $f"; done | sort -rn | head -10)
if [ -n "$big" ]; then say "WARN: large tracked files:"; printf '%s\n' "$big"; else say "OK: no tracked file > 1MB"; fi

say "== 5. 必需文件 =="
for f in README.md server/package.json server/src/sql/seed.sql data/suda/points.json deploy/RUNBOOK.md; do check_present "$f"; done

say "== 6. .env.example 不应含真实值 =="
leak=$(grep -E '^(ADMIN_USERNAME|ADMIN_PASSWORD|AMAP_JS_KEY|AMAP_SECURITY_JSCODE|AMAP_WEATHER_KEY)=.+' server/.env.example 2>/dev/null || true)
if [ -n "$leak" ]; then say "FAIL: .env.example has non-empty secrets"; printf '%s\n' "$leak"; fail=1; else say "OK: .env.example empty secrets"; fi

say ""
[ "$fail" -eq 0 ] && say "RESULT: PASS" || say "RESULT: FAIL"
exit "$fail"
