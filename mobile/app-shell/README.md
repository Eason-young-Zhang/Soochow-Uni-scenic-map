# App Shell

这个目录承载 iOS / iPadOS 的 `Capacitor` 壳工程。

当前阶段目标：

- 打包当前前台 `FrontendPage`
- 为 iPhone / iPad 模拟器提供最小可运行入口
- 为后续原生照片元数据插件预留 iOS 工程基础
- 开发期优先直接加载本地 `dev server`，保持与网页端同源

最低支持 iOS 15.0（Podfile、App target 与 Pods 保持一致）。

`capacitor.config.json` 由 `npm run sync:web` 生成（含本机调试地址），不提交到 Git。

常用命令：

```bash
npm ci
npm run cap:sync
npm run cap:open:ios
```

地图与后端配置来源：

- `APP_API_BASE`
  - App 内置网页模式下的后端地址
  - 默认仍会写入运行时配置，供非同源兜底
  - 开启开发服务器模式时，优先使用 `APP_DEV_SERVER_URL`，其次使用显式设置的 `APP_API_BASE`
- `APP_AMAP_JS_KEY`
  - 可显式覆盖 App 内高德 JSAPI Key
- `APP_USE_DEV_SERVER`
  - 默认 `1`
  - 开启后，`cap sync` 会把 Capacitor 配成直接加载本地 `dev server`
  - 这样 iPhone / iPad 调试时会与网页端保持同源
- `APP_DEV_SERVER_URL`
  - 可手动指定 App 调试期加载的网页地址
  - 真机调试时使用开发机当前的局域网地址，模拟器可使用本机地址
- 如果未显式传入，脚本会优先读取：
  - `server/.env` 中的 `AMAP_JS_KEY`
  - `server/.env` 中的 `AMAP_SERVICE_HOST`

重要说明：

- 开发期默认改为直接加载本地 `dev server` 页面
- 这样 `FrontendMapBoard`、花点/围栏请求、以及高德 `/_AMapService` 安全代理都会和网页端保持同源
- 只有在关闭 `APP_USE_DEV_SERVER` 时，才会回退到 App 内置静态资源 + `APP_API_BASE` 模式
- 因此地图相关配置的“主来源”仍然是 `server/.env`
- 至少应保证以下字段已填写：
  - `AMAP_JS_KEY`
  - `AMAP_SECURITY_JSCODE`

同步前台资源：

```bash
npm run sync:web
```

说明：

- 当前会把根目录前台资源复制到 `www/`
- `www/index.html` 会跳转到 `SUDA-Blossom-Map.html`
- `app-runtime-config.js` 会向前台注入 `window.__APP_API_BASE__`
- 同步时会生成本机的 `capacitor.config.json`。提交前确认未带入生成的 `server.url`
- 默认会优先选择局域网 IP 作为 `server.url`，供模拟器和真机共用同一网页入口
