# 苏大版 demo 验收清单（DSH 执行）

> 验收基线：Codex 完成改名/视觉后，由 DSH 执行并记录证据（命令输出/截图/接口返回）。

## A. 启动与接口（本机）

- [ ] `node src/db.js --init --seed-demo` 成功；`campus_fences=5`、`flowers=17`、`flower_types=15`
- [ ] `deploy/start-server.sh` 后 `/api/health` 返回 200
- [ ] `/api/flowers` 返回 17 条且坐标在天赐庄（120.63–120.65 / 31.29–31.32）
- [ ] `/api/fences` 返回 5 块围栏，含 `tiancizhuang`
- [ ] `/api/weather/current` 返回 `city=苏州市`
- [ ] 后台登录（`/api/admin/login`）成功，dashboard `flowersTotal=17`

## B. 公网访问（临时隧道）

- [ ] `deploy/start-tunnel.sh` 输出 `https://*.trycloudflare.com`
- [ ] 公网 `/api/health` 200；`/api/weather/current` 返回苏州市
- [ ] 公网打开首页：标题/眉标/页脚为苏大视觉，无旧项目品牌遗留
- [ ] 公网打开后台：登录页品牌为苏大

## C. 用户路径（真机 / 浏览器）

- [ ] 桌面与手机宽度下页面可用（地图、筛选、详情、投稿入口）
- [ ] 手机微信内打开：地图加载、定位/选点可用（HTTPS 下 geolocation）
- [ ] 投稿一条（带图）→ 后台 pending 可见 → 审核通过 → 前台出现
- [ ] 后台连续审核/驳回/删除任一操作可用（按原功能验收）
- [ ] 多端：窄屏 390px、桌面 1280px 无横向溢出

## D. 安全与边界

- [ ] 临时链接公网可访问后台页面，但未登录接口 401
- [ ] `/admin` 无凭据无法进入管理功能
- [ ] `.env` / DB / 上传文件 / 凭据文件不在 Git 跟踪中（`git status` 检查）
- [ ] 隧道域名变化后，页面/接口仍可用（重启隧道复验一次）

## E. 交付

- [ ] 空白仓库推送成功，默认分支 `main`，代码可浏览
- [ ] README/使用说明（Codex 产出）覆盖：启动、链接、后台、投稿审核流程
- [ ] 使用说明与 `deploy/RUNBOOK.md` 一致
