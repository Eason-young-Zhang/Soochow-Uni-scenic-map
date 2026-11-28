# 数据库升级与回滚门禁

更新：2026-10-24，任务 06。实现入口为 `server/src/services/databaseUpgradeService.js`、`schemaService.js`、`migrationService.js` 和 `server/src/scripts/migrate.js`。

## 启动与升级分开

普通 `npm start` / `npm run dev` 只检查已有数据库：迁移 checksum、已执行文件缺失、待执行迁移、基础表列/索引、永久删除标记、SQLite quick_check 与外键完整性。未就绪则拒绝启动，不会创建新库、补种子、修复关联或生成派生图片。`getDb()` 也不再补表或改业务记录。首次使用这一版代码时，旧库需要完成下述显式升级流程。

`GET` 花点列表/详情不再隐式插入图库记录。新增迁移 `20261024020000_materialize_legacy_flower_gallery.js` 仅为尚无图库记录的历史花点保存原封面 URL，不猜测派生图、不写文件、不改变投稿关联。已有图库与正式主图保持原样。

## 已有数据库的操作顺序

先确认实际 `DB_PATH` 与 `UPLOAD_DIR`，进入维护窗口停止写入，按 [备份恢复手册](BACKUP_RESTORE_RUNBOOK.md) 创建、校验完整备份，并恢复至新目录。命令从 `server/` 执行；演练时将 `DB_PATH` 指向恢复副本：

```bash
npm run db:migrate:status
npm run db:migrate:dry-run
npm run db:migrate
npm run db:migrate:verify
```

- `status`：只读打开已有数据库；没有迁移表时只列待办，不创建迁移表。
- `dry-run`：用 SQLite backup API 将数据库复制到临时目录，在副本实际运行完整升级并验证，结束后删除临时副本。不会启动应用或处理图片；不能替代长期保留的完整运行数据备份。
- `db:migrate`：显式升级已有库。兼容补列、基础建表、全部待执行迁移和记录处于同一个 `BEGIN IMMEDIATE` 事务；任一阶段失败，整批回滚。
- `verify`：同时输出历史校验 `ok` 与运行就绪 `ready`。还有待执行迁移或缺少运行结构时退出码 1；仅 checksum 正确不代表可启动。
- 路径不存在、历史 checksum 改变、已执行文件缺失、重复唯一关联、外键损坏均报错；不会静默合并、删除或重建业务关联。

副本通过后还要验证业务行为、图库与回滚。在 stable 机器维护窗口内，使用同一候选代码对实际目标数据库执行同样步骤，再切换服务。命令不会替操作者确认主机身份或完整图库备份；这些仍是发布前置条件。

## 新建开发数据库

```bash
npm run db:init
```

默认只建立结构，不填演示花点、围栏或花种。确需演示数据时，在全新空数据库执行：

```bash
npm run db:init -- --seed-demo
```

`--seed-demo` 对已有表的数据库会拒绝执行。已删除、修改月份或修改名称的 seed 花点不会因重启或升级再次被补回。现存围栏不覆盖。`db:init` 不是已有生产数据库的迁移或恢复入口。

## 迁移编写与失败处置

- 文件名为 `YYYYMMDDHHMMSS_name.js` 或 `.sql`，只追加迁移，不改已执行文件。
- JS 导出同步 `up(db, helpers)`，使用已有 `addColumnIfMissing` / `createIndexIfMissing` helper。禁止异步任务、独立 COMMIT/ROLLBACK、外部文件写入和网络副作用，事务只能回滚 SQLite 内部操作。
- 优先向后兼容，保持一项迁移只处理一类变更；不写入秘密，不擅自推断业务关联。
- 失败后保留错误与候选版本，停止发布并调查；事务失败不会保留前面“成功”的部分升级。
- 已成功升级但需要回退版本时，先停止写入；按备份手册恢复到新目录，核对校验和、数据与图库，再由 stable 机器同时切回匹配的代码和数据配置。禁止只回退代码并假定 schema 兼容；如升级后已有新数据，必须先制定保留与合并方案。

## 本机验证与限制

本轮 51/51 测试通过：旧 schema 升级、后续迁移注入失败整批回滚、checksum 拒绝、重复关联拒绝、只读 status/verify/dry-run、旧库启动拒绝、花点 GET 在 SQLite query_only 下可读，以及原有 API/认证/图片生命周期回归。

真实库备份在隔离临时目录演练：新增执行 3 项迁移，总记录变为 4 项；13 花点、2 投稿、12 图库记录、4 围栏、11 花种的原有字段全部一致。故障注入后结构与业务数据回滚；再从原备份恢复的数据库字节校验一致。原数据库 SHA-256 未改变，未切换服务。详细本机证据位于被 Git 忽略的 `artifacts/database-upgrade/local-2026-10-24.json`。

投稿 5、6 原图缺失仍未解决，当前备份 `coverageComplete=false`，只适用于调查演练。异机真实库、完整媒体、stable 启动与回滚仍需验收；下一步以本手册、BACKUP_RESTORE_RUNBOOK.md、RELEASE_SCRIPT_CHECKLIST.md 为准。
