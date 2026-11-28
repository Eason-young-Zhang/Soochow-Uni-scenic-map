# ENGINEERING_GUIDELINES

## 1. 文档目的

本文件用于约束当前项目在“不破坏可运行状态”的前提下持续工程化，而不是为了目录重构而重构。

当前工程目标：

- 可维护
- 可协作
- 可发布
- 可迁移到新的干净仓库

## 2. 当前工程结论

- 当前根目录工作副本是真正的开发基准
- `./versions/*` 是历史稳定快照，不是日常开发真源
- 继续开发必须围绕 `main / dev / feature/* / fix/* / docs/*` 工作
- 当前最重要的工程任务是“清理、迁移、继续开发”，不是大规模结构重写

## 3. 基本原则

### 原则一：兼容优先

所有规范化和迁移工作都应以不破坏前后台和后端启动链路为前提。

### 原则二：工作副本优先

后续需求、修改和排障应优先基于根目录工作副本，而不是 `./versions/*`。

### 原则三：文档与代码同步维护

功能发生变化时，必须同步更新：

- `README.md`
- `TASK_STATUS.md`
- 必要时更新 `CHANGELOG.md`

### 原则四：敏感信息不得入库

真实密钥、账号、密码、`.env` 不得进入文档与 Git 历史。

## 4. Git 使用规范

### 4.1 分支模型

- `main`：稳定发布基线
- `dev`：日常集成主线
- `feature/*`：新功能
- `fix/*`：修复
- `docs/*`：文档维护

### 4.2 基本工作流

```bash
git checkout dev
git pull
git checkout -b feature/your-feature-name
```

开发完成后：

```bash
git add .
git commit -m "feat: your change"
git checkout dev
git merge feature/your-feature-name
git push origin dev
```

## 5. 版本管理规范

### 5.1 当前版本语义

- 稳定版：`V0.3.3.1`
- 开发版：`V0.3.3.1` 之后的持续开发状态

### 5.2 stable 规则

- stable 发布只在当前指定机器进行
- stable 快照目录位于 `./versions/Vx.y.z`
- 切换 stable 时必须检查 `./scripts/start-stable.ps1`

### 5.3 Git Tag

- Git Tag 是正式版本的主依据
- `./versions/*` 是稳定快照副本
- 不是每次开发都要复制 snapshot

## 6. 文档体系规范

核心文档如下：

- `./README.md`
- `./PROJECT_CONTEXT.md`
- `./TASK_STATUS.md`
- `./DEV_CHECKLIST.md`
- `./ENGINEERING_GUIDELINES.md`
- `./CHANGELOG.md`
- `./UI_COMPONENTS.md`
- `./docs/DEV_WORKFLOW.md`
- `./docs/RELEASE_WORKFLOW.md`
- `./docs/MIGRATION_MANIFEST.md`
- `./docs/CODEX_HANDOFF_PROMPT.md`

### 6.1 UI 术语规则

所有 UI 需求、讨论、实现必须优先引用 `./UI_COMPONENTS.md` 的标准名称，避免“这个区域”“那个卡片”这类模糊描述。

## 7. 迁移到新干净文件夹时的工程边界

### 7.1 应迁移

- 前后台页面
- 后端源码
- `scripts/`
- `docs/`
- 根目录核心文档
- `server/.env.example`

### 7.2 不应迁移

- `.git`
- `server/.env`
- `server/node_modules`
- `server/uploads`
- `server/logs`
- 数据库文件
- 历史调试缓存

详细见 `./docs/MIGRATION_MANIFEST.md`。

## 8. 当前最应该继续做的工程事项

### P1

- 完成新干净目录迁移
- 重新初始化 Git 历史
- 继续沿用现有工作流

### P2

- 将 stable 发布文档清单脚本化
- 新增 `scripts/release-stable.ps1`
- 新增发布前检查脚本

### P3

- 强化后台认证
- 增强发布回滚能力
- 增补上线级运维文档

## 9. 当前不建议立刻做的事

- 为了目录美观而大规模重排前后台结构
- 立即迁移到重型前端框架
- 在功能尚未稳定前过度拆分后端层次

## 10. 对下一位开发者的明确建议

- 不要从 `./versions/*` 中继续开发
- 不要把真实密钥写回 README 或文档
- 不要先做“架构美化”，先保证迁移后能继续开发
- 若需要让 Codex 快速接手，请直接使用 `./docs/CODEX_HANDOFF_PROMPT.md`
