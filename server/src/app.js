// 后端应用入口：负责初始化数据库、挂载中间件/路由、提供鉴权与静态资源服务。
require("dotenv").config();

const express = require("express");
const path = require("path");
const { credentialsEqual, createLoginGuard, createSessionStore } = require("./authState");
const fs = require("fs/promises");
const cors = require("cors");
let compression = null;
try {
  compression = require("compression");
} catch (error) {
  compression = null;
}
const config = require("./config");
const { validateSecurityConfig, createSubmissionLimiter } = require("./security");
validateSecurityConfig(config);
const { checkDb } = require("./db");
checkDb();
const { canReadMedia } = require("./services/mediaAccessService");
const { errorHandler, notFoundHandler } = require("./middleware/errorHandler");
const { appendAuditLog, readAuditEntries } = require("./services/adminAuditService");
const { getDashboardSummary, invalidateDashboardSummaryCache } = require("./services/dashboardService");
const { getCurrentWeather, forceRefreshWeather, setRiskShortTtlEnabled } = require("./services/weatherService");
const flowersRouter = require("./routes/flowers");
const submissionsRouter = require("./routes/submissions");
const fencesRouter = require("./routes/fences");
const flowerTypesRouter = require("./routes/flowerTypes");

const app = express();
if (config.trustedProxies.length) app.set("trust proxy", config.trustedProxies);
const frontendRoot = path.resolve(config.rootDir, "..");
const adminAuthEnabled = !config.adminAuthBypass;
const sessionTtlMs = Math.max(1, Number(config.adminSessionHours || 12)) * 60 * 60 * 1000;
const sessionStore = createSessionStore({ ttlMs: sessionTtlMs, maxPerUser: config.adminMaxSessions });
const sessionCookieName = "suda_admin_session";
const loginGuard = createLoginGuard({
  accountMax: config.adminLoginMaxAttempts, ipMax: config.adminLoginIpMaxAttempts,
  globalMax: config.adminLoginGlobalMaxAttempts,
  windowMs: config.adminLoginWindowMinutes * 60 * 1000,
  lockMs: config.adminLoginLockMinutes * 60 * 1000
});
const authCleanupTimer = setInterval(() => { sessionStore.prune(); loginGuard.prune(); }, 30000);
authCleanupTimer.unref();

app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} ${req.method} ${req.path}`);
  next();
});

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Private-Network", "true");
  next();
});
app.use(cors({ origin: config.allowedOrigin }));
if (compression) {
  app.use(compression({ threshold: 1024 }));
}
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.path.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
  next();
});
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));
// 任何成功的写操作（创建/审核/编辑/删除）都会改动后台统计口径，直接失效汇总缓存，
// 避免审核后顶部「待审核」等计数要等 60 秒 TTL 才更新。
app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.on("finish", () => {
      if (res.statusCode < 400) invalidateDashboardSummaryCache();
    });
  }
  next();
});

function getClientIp(req) {
  return req.ip || req.socket.remoteAddress || "";
}

function parseCookies(req) {
  const cookieHeader = String(req.headers.cookie || "");
  return cookieHeader
    .split(";")
    .map((pair) => pair.trim())
    .filter(Boolean)
    .reduce((result, pair) => {
      const index = pair.indexOf("=");
      if (index < 0) return result;
      const key = pair.slice(0, index).trim();
      let value;
      try { value = decodeURIComponent(pair.slice(index + 1).trim()); } catch { return result; }
      result[key] = value;
      return result;
    }, Object.create(null));
}

function setSessionCookie(res, sessionId) {
  const maxAgeSeconds = Math.max(1, Math.floor(sessionTtlMs / 1000));
  const cookie = `${sessionCookieName}=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${config.nodeEnv === "production" ? "; Secure" : ""}`;
  res.setHeader("Set-Cookie", cookie);
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", `${sessionCookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${config.nodeEnv === "production" ? "; Secure" : ""}`);
}

function writeAdminAudit(action, req, detail = {}) {
  appendAuditLog(config.adminLogPath, {
    ts: new Date().toISOString(),
    action,
    method: req.method,
    path: req.baseUrl + req.path,
    ip: getClientIp(req),
    userAgent: String(req.headers["user-agent"] || ""),
    adminUser: req.adminUser || "",
    detail
  });
}

function createSession(username) { return sessionStore.create(username); }

function getSessionFromRequest(req) {
  const cookies = parseCookies(req);
  const sessionId = cookies[sessionCookieName];
  if (!sessionId) return null;
  const session = sessionStore.get(sessionId);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessionStore.delete(sessionId);
    return null;
  }
  return { sessionId, session };
}

function requireAdmin(req, res, next) {
  if (!adminAuthEnabled) {
    req.adminUser = "admin-disabled";
    next();
    return;
  }
  const found = getSessionFromRequest(req);
  if (!found) {
    if (req.baseUrl.startsWith("/api/v2/")) {
      res.status(401).json({ error: { code: "AUTH_REQUIRED", message: "需要管理员登录" } });
      return;
    }
    res.status(401).json({ message: "需要管理员登录" });
    return;
  }
  req.adminUser = found.session.username;
  next();
}

function auditMutation(resourceKey) {
  return (req, res, next) => {
    if (!["POST", "PATCH", "DELETE", "PUT"].includes(req.method)) {
      next();
      return;
    }
    const startedAt = Date.now();
    res.on("finish", () => {
      writeAdminAudit(`mutation:${resourceKey}`, req, {
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt,
        bodyKeys: req.body && typeof req.body === "object" ? Object.keys(req.body) : []
      });
    });
    next();
  };
}

async function renderFrontendHtml(res, fileName) {
  const htmlPath = path.resolve(frontendRoot, fileName);
  let html = await fs.readFile(htmlPath, "utf8");
  const runtimeConfigScript = `<script>window.__AMAP_JS_KEY__=${JSON.stringify(config.amapJsKey || "")};window.__AMAP_SERVICE_HOST__=new URL(${JSON.stringify(config.amapServiceHost || "/_AMapService")},window.location.origin).href;</script>`;
  if (html.includes("</head>")) {
    html = html.replace("</head>", `  ${runtimeConfigScript}\n</head>`);
  } else {
    html = `${runtimeConfigScript}\n${html}`;
  }
  res.type("html").send(html);
}

async function handleAmapServiceProxy(req, res, next) {
  try {
    if (!config.amapSecurityJsCode) {
      res.status(503).json({
        error: "AMAP_SECURITY_NOT_CONFIGURED",
        message: "未配置 AMAP_SECURITY_JSCODE，地图安全代理不可用"
      });
      return;
    }
    const suffix = req.originalUrl.slice(req.baseUrl.length);
    const upstreamPath = suffix.split("?", 1)[0];
    if (upstreamPath && (!upstreamPath.startsWith("/") || upstreamPath.startsWith("//") || upstreamPath.includes("\\"))) {
      return res.status(400).json({ error: "INVALID_AMAP_PATH", message: "Invalid AMap proxy path" });
    }
    const upstreamOrigin = "https://restapi.amap.com";
    const targetUrl = new URL(suffix || "/", upstreamOrigin);
    if (targetUrl.origin !== upstreamOrigin) {
      return res.status(400).json({ error: "INVALID_AMAP_PATH", message: "Invalid AMap proxy path" });
    }
    targetUrl.searchParams.set("jscode", config.amapSecurityJsCode);

    const method = String(req.method || "GET").toUpperCase();
    const headers = { Accept: "application/json,text/plain,*/*" };
    const fetchOptions = { method, headers, redirect: "manual", signal: AbortSignal.timeout(10000) };
    if (method !== "GET" && method !== "HEAD" && req.body && typeof req.body === "object") {
      const form = new URLSearchParams();
      Object.entries(req.body).forEach(([key, value]) => {
        if (value === undefined || value === null) return;
        form.append(key, String(value));
      });
      fetchOptions.body = form.toString();
      headers["Content-Type"] = "application/x-www-form-urlencoded;charset=UTF-8";
    }
    const upstream = await fetch(targetUrl.toString(), fetchOptions);
    if (upstream.status >= 300 && upstream.status < 400) {
      return res.status(502).json({ error: "AMAP_UPSTREAM_REDIRECT", message: "Unexpected AMap upstream redirect" });
    }
    const text = await upstream.text();
    res.status(upstream.status);
    const contentType = upstream.headers.get("content-type");
    if (contentType) {
      res.setHeader("Content-Type", contentType);
    }
    res.send(text);
  } catch (error) {
    next(error);
  }
}

function isAdminRequest(req) {
  return config.adminAuthBypass || Boolean(getSessionFromRequest(req));
}

// Media is served only when referenced by an accessible record; raw/orphan uploads are private.
for (const [prefix, root] of [["/uploads", config.uploadDir], ["/TestPic", path.join(frontendRoot, "TestPic")]]) {
  app.get(`${prefix}/:filename`, (req, res, next) => {
    const filename = req.params.filename;
    if (!filename || filename.includes("/") || filename.includes("\\") || filename.startsWith(".")) return notFoundHandler(req, res);
    const mediaUrl = `${prefix}/${filename}`;
    if (!canReadMedia(mediaUrl, isAdminRequest(req))) return notFoundHandler(req, res);
    res.setHeader("Cache-Control", "private, no-cache");
    res.sendFile(filename, { root, dotfiles: "deny", cacheControl: false }, (error) => {
      if (error) next(error);
    });
  });
}
app.get("/SUDA-Admin.html", async (req, res, next) => {
  try {
    await renderFrontendHtml(res, "SUDA-Admin.html");
  } catch (error) {
    next(error);
  }
});
app.get("/SUDA-Blossom-Map.html", async (req, res, next) => {
  try {
    await renderFrontendHtml(res, "SUDA-Blossom-Map.html");
  } catch (error) {
    next(error);
  }
});
app.use(config.amapServiceHost || "/_AMapService", handleAmapServiceProxy);
app.use("/versions", (req, res) => {
  res.status(404).json({
    error: "NOT_FOUND",
    message: "Route not found"
  });
});
const publicFiles = [
  "app-runtime-config.js", "shared-image-upload.js", "shared-submission-skills.js", "shared-submission-agent.js",
  "mobile/app-shell/web/native-photo-bridge.js", "frontend/shared/api/frontend-api-client.js",
  "frontend/shared/api/admin-v2-client.js",
  "frontend/shared/app/frontend-data-app-service.js", "frontend/shared/app/submission-app-service.js",
  "frontend/shared/app/submission-location.js", "frontend/shared/app/submission-upload.js",
  "frontend/shared/app/flower-detail.js", "frontend/shared/app/map-viewport.js",
  "docs/PRIVACY_AND_SUBMISSION_POLICY.md", "frontend/assets/soochow-seal.png", "frontend/assets/soochow-wordmark.png"
];
for (const file of publicFiles) {
  app.get(`/${file}`, (req, res, next) => res.sendFile(file, { root: frontendRoot, dotfiles: "deny" }, error => {
    if (error) next(error);
  }));
}

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    service: "suda-blossom-map-server"
  });
});

app.get("/api/weather/current", async (req, res, next) => {
  try {
    const data = await getCurrentWeather();
    res.json({
      ok: true,
      data
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/weather/control", requireAdmin, async (req, res, next) => {
  try {
    const data = await getCurrentWeather();
    res.json({
      ok: true,
      data
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/weather/refresh", requireAdmin, async (req, res, next) => {
  try {
    const data = await forceRefreshWeather();
    writeAdminAudit("weather-manual-refresh", req, {
      remainingHour: data && data.control && data.control.manualRefresh ? data.control.manualRefresh.remainingHour : null,
      remainingDay: data && data.control && data.control.manualRefresh ? data.control.manualRefresh.remainingDay : null
    });
    res.json({
      ok: true,
      data
    });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/admin/weather/risk-short-ttl", requireAdmin, (req, res, next) => {
  try {
    const enabled = req.body && req.body.enabled === true;
    const control = setRiskShortTtlEnabled(enabled);
    writeAdminAudit("weather-risk-short-ttl-toggle", req, { enabled });
    res.json({
      ok: true,
      data: {
        control
      }
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/login", (req, res) => {
  if (!adminAuthEnabled) {
    res.json({ ok: true, authEnabled: false, user: "admin-disabled" });
    return;
  }
  if (typeof req.body?.username !== "string" || typeof req.body?.password !== "string" || req.body.username.length > 128 || req.body.password.length > 1024) {
    return res.status(400).json({ message: "登录字段格式无效" });
  }
  const username = req.body.username.trim();
  const password = req.body.password;
  const guard = loginGuard.check(getClientIp(req), username);
  if (guard.blocked) {
    writeAdminAudit("login-blocked", req, { username, retryAfterSec: guard.retryAfterSec });
    res.setHeader("Retry-After", String(guard.retryAfterSec));
    res.status(429).json({ message: `登录尝试过于频繁，请 ${guard.retryAfterSec} 秒后再试` });
    return;
  }
  const usernameMatches = credentialsEqual(username, config.adminUsername);
  const passwordMatches = credentialsEqual(password, config.adminPassword);
  if (!usernameMatches || !passwordMatches) {
    const state = loginGuard.failed(getClientIp(req), username);
    writeAdminAudit("login-failed", req, { username, failedCount: state.failedCount, locked: Boolean(state.lockUntil && state.lockUntil > Date.now()) });
    res.status(401).json({ message: "账号或密码错误" });
    return;
  }
  loginGuard.succeeded(username);
  const sessionId = createSession(username);
  setSessionCookie(res, sessionId);
  req.adminUser = username;
  writeAdminAudit("login-success", req, { username });
  res.json({ ok: true, authEnabled: true, user: username });
});

app.post("/api/admin/logout", requireAdmin, (req, res) => {
  const found = getSessionFromRequest(req);
  if (found) {
    sessionStore.delete(found.sessionId);
  }
  writeAdminAudit("logout", req, {});
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get("/api/admin/session", (req, res) => {
  if (!adminAuthEnabled) {
    res.json({ ok: true, authEnabled: false, authenticated: true, user: "admin-disabled" });
    return;
  }
  const found = getSessionFromRequest(req);
  if (!found) {
    res.json({ ok: true, authEnabled: true, authenticated: false });
    return;
  }
  res.json({ ok: true, authEnabled: true, authenticated: true, user: found.session.username });
});

app.get("/api/admin/dashboard/summary", requireAdmin, (req, res) => {
  res.json({
    ok: true,
    data: getDashboardSummary()
  });
});

app.get("/api/admin/audit-log", requireAdmin, (req, res) => {
  const entries = readAuditEntries(config.adminLogPath, {
    limit: req.query && req.query.limit,
    action: req.query && req.query.action
  });
  writeAdminAudit("audit-log-read", req, {
    limit: req.query && req.query.limit ? String(req.query.limit) : "",
    action: req.query && req.query.action ? String(req.query.action) : "",
    count: entries.length
  });
  res.json({
    ok: true,
    items: entries
  });
});

const limitSubmission = createSubmissionLimiter({
  windowMs: config.submissionRateWindowMs, max: config.submissionRateMax, globalMax: config.submissionGlobalRateMax
});
app.use("/api/v2/admin", requireAdmin, require("./routes/adminSubmissionsV2"));
app.use("/api/v2/flowers", require("./routes/publicFlowersV2"));
app.use("/api/v2/submissions", require("./routes/submissionsV2")(limitSubmission));
app.use("/api/submissions", (req, res, next) => {
  if (req.method === "POST" && req.path === "/") return limitSubmission(req, res, next);
  return requireAdmin(req, res, next);
}, auditMutation("submissions"), submissionsRouter);
app.use("/api/flowers", (req, res, next) => {
  req.canReadDeleted = isAdminRequest(req);
  if (["GET", "HEAD"].includes(req.method) && req.query.includeDeleted !== "1" && req.query.view !== "admin-lite") {
    next();
    return;
  }
  requireAdmin(req, res, next);
}, auditMutation("flowers"), flowersRouter);
app.use("/api/fences", (req, res, next) => {
  if (req.method === "GET") {
    next();
    return;
  }
  requireAdmin(req, res, next);
}, auditMutation("fences"), fencesRouter);
app.use("/api/flower-types", (req, res, next) => {
  if (req.method === "GET") {
    next();
    return;
  }
  requireAdmin(req, res, next);
}, auditMutation("flower-types"), flowerTypesRouter);

app.get("/admin", async (req, res, next) => {
  try {
    await renderFrontendHtml(res, "SUDA-Admin.html");
  } catch (error) {
    next(error);
  }
});

app.get("/", async (req, res, next) => {
  try {
    await renderFrontendHtml(res, "SUDA-Blossom-Map.html");
  } catch (error) {
    next(error);
  }
});

app.use(notFoundHandler);
app.use(errorHandler);

app.listen(config.port, config.host, () => {
  console.log(`Soochow Campus Map server listening on http://${config.host}:${config.port}`);
  console.log(`LAN access: http://<your-lan-ip>:${config.port}`);
  console.log(`Uploads served from ${path.relative(process.cwd(), config.uploadDir)}`);
});
