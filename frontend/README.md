# Frontend Migration Scaffold

这个目录用于承接前台从单文件 `FrontendPage` 向组件化 / API 化结构迁移后的新代码。

当前阶段目标：

- 不立即替换现有 `SUDA-Blossom-Map.html`
- 先为共享 API、共享领域逻辑、平台适配层和设备壳层预留稳定目录
- 为后续 `Capacitor` iOS / iPadOS App 落地提供代码落点

建议职责：

- `shared/api`：HTTP client 与业务 API 封装
- `shared/domain`：数据模型、业务规则、映射
- `shared/app`：agent、store、use case
- `shared/adapters`：地图、上传、定位、原生桥接适配器
- `web/phone`：iPhone portrait-first `FrontendPage` 壳
- `web/ipad`：iPad landscape-first `FrontendPage` 壳
- `admin/ipad-entry`：iPad App 内的后台入口桥接

迁移路线详见：

- `docs/IOS_IPADOS_APP_PLAN.md`
- `docs/FRONTEND_COMPONENTIZATION_PLAN.md`

> 当前仅含 `.gitkeep` 的子目录是计划中的组件化落点，尚未废弃；清理前先确认迁移计划与引用。
