// 配置中心：统一读取 .env 并导出后端运行时所需参数。
const path = require("path");
const os = require("os");
const dotenv = require("dotenv");

const rootDir = path.resolve(__dirname, "..");
dotenv.config({ path: path.resolve(rootDir, ".env") });

// 跨平台默认：仓库内 server/data/app.db（.env.example 默认同样指向这里）。
// 历史 Windows 机器若仍用 Windows 本地应用数据目录 路径，请显式设置 DB_PATH。
const defaultDbPath = path.resolve(rootDir, "data", "app.db");

function toNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

module.exports = {
  rootDir,
  trustedProxies: String(process.env.TRUSTED_PROXIES || "").split(",").map(s => s.trim()).filter(Boolean),
  nodeEnv: process.env.NODE_ENV || "development",
  adminAuthBypass: process.env.ADMIN_AUTH_BYPASS === "1",
  submissionRateWindowMs: Math.max(1000, toNumber(process.env.SUBMISSION_RATE_WINDOW_MS, 600000)),
  submissionRateMax: Math.max(1, toNumber(process.env.SUBMISSION_RATE_MAX, 20)),
  submissionGlobalRateMax: Math.max(1, toNumber(process.env.SUBMISSION_GLOBAL_RATE_MAX, 200)),
  port: toNumber(process.env.PORT, 3300),
  host: String(process.env.HOST || "0.0.0.0").trim() || "0.0.0.0",
  dbPath: process.env.DB_PATH === ":memory:"
    ? ":memory:"
    : process.env.DB_PATH
      ? path.resolve(rootDir, process.env.DB_PATH)
      : defaultDbPath,
  uploadDir: path.resolve(rootDir, process.env.UPLOAD_DIR || "./uploads"),
  maxFileSizeMb: Math.max(1, toNumber(process.env.MAX_FILE_SIZE_MB, 10)),
  maxDerivedImageMb: Math.max(1, toNumber(process.env.MAX_DERIVED_IMAGE_MB, 12)),
  uploadQuotaMb: Math.max(1, toNumber(process.env.UPLOAD_QUOTA_MB, 1024)),
  uploadMinFreeMb: Math.max(0, toNumber(process.env.UPLOAD_MIN_FREE_MB, 128)),
  uploadMaxConcurrent: Math.max(1, Math.floor(toNumber(process.env.UPLOAD_MAX_CONCURRENT, 2))),
  uploadTimeoutMs: Math.max(1000, toNumber(process.env.UPLOAD_TIMEOUT_MS, 60000)),
  allowedOrigin: process.env.ALLOWED_ORIGIN || "*",
  v2PublicWritesEnabled: String(process.env.V2_PUBLIC_WRITES_ENABLED || "0").trim() === "1",
  adminUsername: String(process.env.ADMIN_USERNAME || "").trim(),
  adminPassword: String(process.env.ADMIN_PASSWORD || "").trim(),
  adminSessionHours: toNumber(process.env.ADMIN_SESSION_HOURS, 12),
  adminLogPath: path.resolve(rootDir, process.env.ADMIN_LOG_PATH || "./logs/admin-audit.log"),
  adminLoginMaxAttempts: Math.max(1, toNumber(process.env.ADMIN_LOGIN_MAX_ATTEMPTS, 5)),
  adminLoginIpMaxAttempts: Math.max(1, toNumber(process.env.ADMIN_LOGIN_IP_MAX_ATTEMPTS, 20)),
  adminLoginGlobalMaxAttempts: Math.max(1, toNumber(process.env.ADMIN_LOGIN_GLOBAL_MAX_ATTEMPTS, 200)),
  adminMaxSessions: Math.max(1, toNumber(process.env.ADMIN_MAX_SESSIONS, 5)),
  adminLoginWindowMinutes: Math.max(1, toNumber(process.env.ADMIN_LOGIN_WINDOW_MINUTES, 10)),
  adminLoginLockMinutes: Math.max(1, toNumber(process.env.ADMIN_LOGIN_LOCK_MINUTES, 15)),
  // 阶段B：默认关闭 512 缩略图生成，仅保留兼容开关用于紧急回滚。
  generateThumbnail512: String(process.env.GENERATE_THUMBNAIL_512 || "0").trim() === "1",
  amapJsKey: String(process.env.AMAP_JS_KEY || "").trim(),
  amapSecurityJsCode: String(process.env.AMAP_SECURITY_JSCODE || "").trim(),
  amapServiceHost: String(process.env.AMAP_SERVICE_HOST || "/_AMapService").trim() || "/_AMapService",
  amapWeatherKey: String(process.env.AMAP_WEATHER_KEY || "").trim(),
  amapWeatherCity: String(process.env.AMAP_WEATHER_CITY || "320500").trim() || "320500",
  amapWeatherTtlMs: toNumber(process.env.AMAP_WEATHER_TTL_MS, 60 * 60 * 1000),
  amapWeatherRiskTtlMs: toNumber(process.env.AMAP_WEATHER_RISK_TTL_MS, 5 * 60 * 1000),
  amapWeatherRiskShortTtlEnabled: String(process.env.AMAP_WEATHER_RISK_SHORT_TTL_ENABLED || "0").trim() !== "0",
  amapWeatherRiskShortTtlDurationMs: toNumber(process.env.AMAP_WEATHER_RISK_SHORT_TTL_DURATION_MS, 60 * 60 * 1000),
  amapWeatherManualRefreshHourlyLimit: toNumber(process.env.AMAP_WEATHER_MANUAL_REFRESH_HOURLY_LIMIT, 6),
  amapWeatherManualRefreshDailyLimit: toNumber(process.env.AMAP_WEATHER_MANUAL_REFRESH_DAILY_LIMIT, 24),
  phenologyForecastDays: Math.max(3, Math.min(14, toNumber(process.env.PHENOLOGY_FORECAST_DAYS, 7))),
  phenologyPreheatDays: Math.max(1, Math.min(60, toNumber(process.env.PHENOLOGY_PREHEAT_DAYS, 15))),
  phenologyCooldownDays: Math.max(1, Math.min(90, toNumber(process.env.PHENOLOGY_COOLDOWN_DAYS, 20))),
  phenologyPeakStartRatio: Math.max(0.05, Math.min(0.45, toNumber(process.env.PHENOLOGY_PEAK_START_RATIO, 0.2))),
  phenologyPeakEndRatio: Math.max(0.5, Math.min(0.95, toNumber(process.env.PHENOLOGY_PEAK_END_RATIO, 0.72))),
  phenologyAgeDecayDays: Math.max(3, Math.min(60, toNumber(process.env.PHENOLOGY_AGE_DECAY_DAYS, 14)))
};
