# DEV_WORKFLOW

## 1. 目标

本规范用于约束 **多台电脑同步开发 dev 版** 的日常流程，并明确：

- 哪些内容进入 Git
- 哪些内容只保留在本机
- 哪台机器负责 stable 发布

默认原则：

- 所有开发机都可以参与 `dev`
- 只有 stable 机器负责正式发布
- stable 快照继续保留在本地 `versions/` 体系内

## 2. 分支模型

推荐采用轻量模型：

- `main`：稳定发布分支，只接收可发布代码
- `dev`：日常集成分支，多台开发机同步的主工作线
- `feature/*`：功能开发分支
- `fix/*`：缺陷修复分支
- `docs/*`：文档维护分支

并行推进网页端与 iOS / iPadOS Capacitor 时，还应遵循：

- Web 地图体验与 iOS 壳工程使用不同 `feature/*` 分支
- 不在同一个 commit 中混入 Web 页面改动和 `mobile/app-shell/**` 改动
- 多个 Codex 对话并行时按 workstream 隔离

详细隔离方案见 [PARALLEL_WORKSTREAM_ISOLATION.md](./PARALLEL_WORKSTREAM_ISOLATION.md)。

App 分支中的共享前台改动同步回 `dev` 时，使用 [APP_WEB_SYNC_GUIDE.md](./APP_WEB_SYNC_GUIDE.md) 判断哪些内容应同步、哪些内容应保留为 App-only 或本机 runtime 配置。

命名示例：

- `feature/phenology-v2`
- `feature/admin-theme-editor`
- `fix/weather-refresh-limit`
- `docs/dev-release-workflow`

## 3. 多机开发原则

### 3.1 所有开发机都应遵循

- 从同一个远程仓库同步代码
- 每次开始工作前先同步 `dev`
- 功能开发优先在 `feature/*` 上完成
- 不在不同电脑上同时修改同一功能分支中的同一批文件

### 3.2 不建议跨机直接同步的内容

以下内容不作为多机同步开发对象：

- `server/.env`
- 数据库文件
- 上传目录
- 日志目录
- stable 运行副本中的运行数据
- `node_modules`

## 4. 日常开发流程

### 4.1 开始新任务

```bash
git checkout dev
git pull
git checkout -b feature/your-feature-name
```

### 4.2 开发中切换电脑

在当前电脑：

```bash
git add .
git commit -m "feat: progress on your feature"
git push -u origin feature/your-feature-name
```

在另一台电脑：

```bash
git checkout dev
git pull
git checkout feature/your-feature-name
git pull
```

### 4.3 合并回 dev

```bash
git checkout dev
git pull
git merge feature/your-feature-name
git push origin dev
```

## 5. 提交规范

推荐统一使用 Conventional Commits：

- `feat:` 新功能
- `fix:` 缺陷修复
- `refactor:` 重构
- `docs:` 文档更新
- `style:` 纯样式调整
- `chore:` 杂项维护

示例：

```text
feat: add phenology forecast v2
fix: preserve map viewport after reload
docs: add dev and release workflow
```

## 6. 仓库边界

### 6.1 应提交到 Git 的内容

- 前台页面
- 后台页面
- 后端源码
- 配置模板 `server/.env.example`
- 启动脚本
- 核心项目文档

### 6.2 不应提交到 Git 的内容

- `server/.env`
- `server/uploads/`
- `server/logs/`
- 数据库文件
- `server/node_modules/`
- stable 副本中的运行时文件

## 7. 开发机职责

开发机只负责：

- 开发 `feature/*`
- 合并到 `dev`
- 本地验证 dev 行为

开发机不负责：

- 生成正式 stable 快照
- 修改 stable 启动入口
- 在 `main` 上做随意实验

## 8. 推荐检查清单

每次推送到 `dev` 前建议确认：

- 功能路径已自测
- 前后台主要页面可打开
- 没有新增明显诊断错误
- 版本相关文档未被误改
- 未把本机配置、上传、日志、数据库带入提交

## 9. 与 stable 的关系

- `dev` 可以持续迭代
- `main` 只承接经过验证的内容
- stable 快照由发布机单独生成
- 开发机不直接维护 `versions/` 中的运行数据

## 10. 最小推荐工作流

1. 所有新功能先建 `feature/*`
2. 功能完成后合并到 `dev`
3. 在一台主力机验证 `dev`
4. 由 stable 机器负责后续发布动作
