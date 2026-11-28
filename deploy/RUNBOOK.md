# 苏大版 demo · 试用期运行手册（DSH）

试用期约 1 周：本机服务（127.0.0.1:3300）+ Cloudflare 临时隧道；全量版随后同步到 GitHub 仓库（不上线）。

## 启动 / 停止 / 重启

```bash
bash deploy/start-server.sh     # 启动后端（3300）
bash deploy/start-tunnel.sh     # 启动临时隧道，打印 PUBLIC URL 并写入 deploy/tunnel-url.txt
bash deploy/status.sh           # 查看状态与当前链接
bash deploy/restart-all.sh      # 重启（临时链接会变）
bash deploy/stop.sh             # 停止（数据保留）
```

后台入口：`http://127.0.0.1:3300/admin`（本机）或 `<隧道地址>/admin`（公网）。
账号：见 `deploy/LOCAL-CREDENTIALS.txt`（不入库）。

## 试用期注意事项

1. **电脑必须开机、联网、不休眠**——合盖即断；建议插电并运行 `bash deploy/keep-awake.sh`。
2. **临时链接每次重启隧道都会变**；链接失效时重新执行 `deploy/start-tunnel.sh` 并把新地址发给对方。
3. **高德 Key 复用**旧项目：JS Key 已实测可在 trycloudflare 域名下加载；若地图空白，先查浏览器控制台 AMap 报错，再考虑在高德控制台加白名单。
4. **后台暴露在公网**（临时链接、无 MFA）：账号密码要强；试用结束立即停服务。
5. **数据**：DB `server/data/app.db`；上传 `server/uploads/`；备份用 `node scripts/backup-runtime-data.mjs --out <仓库外目录>`。
6. **隧道/Clash**：本机出站走 Clash 代理，隧道经香港节点；若隧道断，先确认 Clash 正常，再重启隧道。
7. **试用结束**：`bash deploy/stop.sh`；把 `server/data/` 和 `server/uploads/` 备份留档。

## 全量版交付

- 代码完整推送至 https://github.com/Eason-young-Zhang/Soochow-Uni-scenic-map.git（空仓库，gh 已登录）。
- 推送前确认：`.env`、`server/data`、`server/uploads`、`server/logs`、`deploy/logs`、`deploy/LOCAL-CREDENTIALS.txt`、`data/suda/source/` 均未入库。
