# Server Skeleton

> 安全配置变更：必须配置 ADMIN_USERNAME 和 ADMIN_PASSWORD。仅本机调试可使用 NODE_ENV=development、HOST=127.0.0.1、ADMIN_AUTH_BYPASS=1。生产环境禁止绕过。详见 [P0 修复记录](../docs/P0_REMEDIATION_2026-10-24.md)。

## 1. Install

```powershell
cd server
Copy-Item .env.example .env
npm install
```

## 2. Initialize DB

```powershell
npm run db:init
```

Default DB location:

- `旧版 Windows 本地应用数据目录（当前默认 <server>/data/app.db）`

Reason:

- SQLite is much more stable there than inside a OneDrive-synced project folder.

## 2.1 Migration Workflow

```powershell
npm run db:migrate:status
npm run db:migrate
npm run db:migrate:verify
```

- `db:migrate:status`: show applied / pending migrations
- `db:migrate`: apply pending migration files in `src/migrations/`
- `db:migrate:verify`: verify checksum and file consistency
- create new migration template:
  - `npm run db:migrate:new -- add_some_change`

Important rules:

- Never edit a migration file that has already been applied.
- Always append a new migration file.
- Migration file name pattern: `YYYYMMDDHHMMSS_name.(js|sql)`.

## 3. Start

```powershell
npm run dev
```

Default server:

- `http://localhost:3300`

Main endpoints:

- `GET /api/health`
- `GET /api/flowers`
- `GET /api/fences`
- `GET /api/submissions`
- `POST /api/submissions`
- `PATCH /api/submissions/:id/review`
- `DELETE /api/flowers/:id/permanent` (hard delete for already soft-deleted flower)

## 4. Admin Login Settings

Set admin credentials in `server/.env`:

- `ADMIN_USERNAME`
- `ADMIN_PASSWORD`
- `ADMIN_SESSION_HOURS` (optional, default `12`)
- `ADMIN_LOG_PATH` (optional, default `./logs/admin-audit.log`)
- `ADMIN_LOGIN_MAX_ATTEMPTS` (optional, default `5`)
- `ADMIN_LOGIN_WINDOW_MINUTES` (optional, default `10`)
- `ADMIN_LOGIN_LOCK_MINUTES` (optional, default `15`)
- `GENERATE_THUMBNAIL_512` (optional, default `0`; stage-B 默认关闭 512 生成，仅用于兼容回滚)
- `AMAP_WEATHER_RISK_SHORT_TTL_ENABLED` (optional, default `0`)
- `AMAP_WEATHER_RISK_SHORT_TTL_DURATION_MS` (optional, default `3600000`)
- `AMAP_WEATHER_RISK_TTL_MS` (optional, default `300000`)
- `AMAP_WEATHER_MANUAL_REFRESH_HOURLY_LIMIT` (optional, default `6`)
- `AMAP_WEATHER_MANUAL_REFRESH_DAILY_LIMIT` (optional, default `24`)
- `PHENOLOGY_FORECAST_DAYS` (optional, default `7`)
- `PHENOLOGY_PREHEAT_DAYS` (optional, default `15`)
- `PHENOLOGY_COOLDOWN_DAYS` (optional, default `20`)
- `PHENOLOGY_PEAK_START_RATIO` (optional, default `0.2`)
- `PHENOLOGY_PEAK_END_RATIO` (optional, default `0.72`)
- `PHENOLOGY_AGE_DECAY_DAYS` (optional, default `14`)

Login flow:

- Open `http://localhost:3300/admin`
- If auth is enabled, the page will ask for username/password
- Successful login creates a temporary session cookie
- Admin operations and login events are recorded to the audit log file
- Failed login attempts are rate-limited and temporarily locked by IP+username window

## 5. Expected `POST /api/submissions` fields

- `image`
- `name`
- `type`
- `customType`
- `status`
- `period`
- `month`
- `locationText`
- `note`
- `lng`
- `lat`
- `locationSource`

## 6. Notes

- Current implementation stores files under `server/uploads/`
- Approved submissions will be copied into `flowers`
- `GET /api/submissions` is read-only and does not rebuild `flowers` as a side effect
- Submission review map should only render `pending/rejected` points in admin UI
- Local developer reconciliation script: `npm run links:reconcile` (`--apply` optional)
- This is a minimal skeleton, not a production-ready backend
- Weather monitor supports admin manual refresh with quota control:
  - hourly manual refresh limit: 6
  - daily manual refresh limit: 24
  - risk-weather short TTL can be toggled in admin UI (auto-off after 1 hour)

## 6.1 AMap 技术文档（开发必读）

- Web 端（JavaScript API）文档：
  [https://lbs.amap.com/api/javascript-api/summary](https://lbs.amap.com/api/javascript-api/summary)
- Web 服务（REST API）文档：
  [https://lbs.amap.com/api/webservice/summary](https://lbs.amap.com/api/webservice/summary)

说明：

- 前台/后台地图渲染能力依赖高德 JavaScript API。
- 天气与部分服务端能力依赖高德 Web 服务接口。

## 6.2 图片规范（thumbnail 512 已弃用）

- `thumbnail(512)` 已标记为弃用能力，仅用于兼容历史数据，不应在新功能中继续依赖。
- 新增或改造图片链路时，优先使用：
  - marker：`64`
  - card：`256`
  - full：原图/处理大图
- 开发中应避免新增 `thumbnailUrl/thumbnail_url` 字段依赖；若必须兼容，需放在最后兜底分支。
- 新接口设计默认不再以 `thumbnail(512)` 作为主返回字段；必要时应在文档中明确“兼容字段，仅过渡使用”。

## 7. Submission Approval Flow

```mermaid
flowchart TD
  A[POST /api/submissions] --> B[(submissions)]
  B --> C[PATCH /api/submissions/:id/review]
  C -->|approved| D[insertFlowerFromSubmission]
  D --> E[(flowers)]
  D --> F[submissions.approved_flower_id]
  D --> G[flowers.submission_id]
  C -->|rejected/deleted/pending| H[softDeleteSubmissionFlower]
```

Service-level invariants:

- Approved submission and flower linkage is one-to-one.
- `submissions.approved_flower_id` and `flowers.submission_id` must stay mutually traceable.
- On status rollback (`rejected`/`deleted`/`pending`), linked flower is soft-deleted.
- Startup schema normalization repairs historical broken links before enforcing unique indexes.
- Online editable source of truth is `flowers`; approved `submissions` are archive/trace data.
