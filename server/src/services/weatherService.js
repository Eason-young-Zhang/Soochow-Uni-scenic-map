// 天气服务：对接高德天气 Web 服务，并提供缓存、手动刷新限额与风险短 TTL 控制。
const config = require("../config");

const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;
const FIVE_MIN_MS = 5 * 60 * 1000;
const BASE_CACHE_TTL_MS = Math.max(5 * 60 * 1000, Number(config.amapWeatherTtlMs) || ONE_HOUR_MS);
const RISK_CACHE_TTL_MS = Math.max(FIVE_MIN_MS, Number(config.amapWeatherRiskTtlMs) || FIVE_MIN_MS);
const RISK_SHORT_TTL_DURATION_MS = Math.max(FIVE_MIN_MS, Number(config.amapWeatherRiskShortTtlDurationMs) || ONE_HOUR_MS);
const MANUAL_REFRESH_HOURLY_LIMIT = Math.max(1, Number(config.amapWeatherManualRefreshHourlyLimit) || 6);
const MANUAL_REFRESH_DAILY_LIMIT = Math.max(MANUAL_REFRESH_HOURLY_LIMIT, Number(config.amapWeatherManualRefreshDailyLimit) || 24);

const RAIN_KEYWORDS = ["雨", "雷", "雪", "冰雹", "暴风"];

let weatherCache = {
  expiresAt: 0,
  data: null
};
let inflightPromise = null;
let weatherRequestTimestamps = [];
let manualRefreshTimestamps = [];
let riskShortTtlUntilMs = config.amapWeatherRiskShortTtlEnabled ? (Date.now() + RISK_SHORT_TTL_DURATION_MS) : 0;

function serviceUnavailable(message) {
  const error = new Error(message);
  error.status = 503;
  error.code = "WEATHER_UNAVAILABLE";
  return error;
}

function tooManyRequests(message, retryAfterSec) {
  const error = new Error(message);
  error.status = 429;
  error.code = "WEATHER_MANUAL_REFRESH_LIMIT";
  error.retryAfterSec = Math.max(1, Number(retryAfterSec) || 1);
  return error;
}

function normalizeLiveWeather(live) {
  return {
    provider: "amap",
    city: String(live.city || ""),
    adcode: String(live.adcode || ""),
    weather: String(live.weather || ""),
    temperature: String(live.temperature || ""),
    humidity: String(live.humidity || ""),
    windDirection: String(live.winddirection || ""),
    windPower: String(live.windpower || ""),
    reportTime: String(live.reporttime || ""),
    fetchedAt: new Date().toISOString(),
    ttlMs: BASE_CACHE_TTL_MS
  };
}

function parseWindPower(rawWindPower) {
  const text = String(rawWindPower || "").trim();
  if (!text) return 0;
  const matched = text.match(/(\d+)/);
  if (!matched) return 0;
  const level = Number(matched[1]);
  return Number.isFinite(level) ? level : 0;
}

function isRiskWeatherData(data) {
  if (!data || typeof data !== "object") return { hit: false, reason: "" };
  const weatherText = String(data.weather || "");
  if (RAIN_KEYWORDS.some((keyword) => weatherText.includes(keyword))) {
    return { hit: true, reason: "rain_or_storm" };
  }
  const windLevel = parseWindPower(data.windPower);
  if (windLevel >= 5) {
    return { hit: true, reason: "wind_level_high" };
  }
  return { hit: false, reason: "" };
}

function isRiskShortTtlEnabled(now = Date.now()) {
  if (riskShortTtlUntilMs <= 0) return false;
  if (riskShortTtlUntilMs <= now) {
    riskShortTtlUntilMs = 0;
    return false;
  }
  return true;
}

function pruneWeatherRequestTimestamps(now = Date.now()) {
  const windowStart = now - ONE_DAY_MS;
  weatherRequestTimestamps = weatherRequestTimestamps.filter((ts) => ts >= windowStart);
}

function pruneManualRefreshTimestamps(now = Date.now()) {
  const windowStart = now - ONE_DAY_MS;
  manualRefreshTimestamps = manualRefreshTimestamps.filter((ts) => ts >= windowStart);
}

function recordWeatherRequest() {
  const now = Date.now();
  weatherRequestTimestamps.push(now);
  pruneWeatherRequestTimestamps(now);
}

function getLast24hRequestCount() {
  const now = Date.now();
  pruneWeatherRequestTimestamps(now);
  return weatherRequestTimestamps.length;
}

function getManualRefreshQuota(now = Date.now()) {
  pruneManualRefreshTimestamps(now);
  const oneHourStart = now - ONE_HOUR_MS;
  const usedHour = manualRefreshTimestamps.filter((ts) => ts >= oneHourStart).length;
  const usedDay = manualRefreshTimestamps.length;
  return {
    hourlyLimit: MANUAL_REFRESH_HOURLY_LIMIT,
    dailyLimit: MANUAL_REFRESH_DAILY_LIMIT,
    usedHour,
    usedDay,
    remainingHour: Math.max(0, MANUAL_REFRESH_HOURLY_LIMIT - usedHour),
    remainingDay: Math.max(0, MANUAL_REFRESH_DAILY_LIMIT - usedDay)
  };
}

function consumeManualRefreshQuota() {
  const now = Date.now();
  pruneManualRefreshTimestamps(now);
  const oneHourStart = now - ONE_HOUR_MS;
  const hourRecords = manualRefreshTimestamps.filter((ts) => ts >= oneHourStart);
  if (hourRecords.length >= MANUAL_REFRESH_HOURLY_LIMIT) {
    const oldestInHour = hourRecords[0];
    const retryAfterSec = Math.ceil((oldestInHour + ONE_HOUR_MS - now) / 1000);
    throw tooManyRequests("手动刷新已达每小时上限（6 次）", retryAfterSec);
  }
  if (manualRefreshTimestamps.length >= MANUAL_REFRESH_DAILY_LIMIT) {
    const oldestInDay = manualRefreshTimestamps[0];
    const retryAfterSec = Math.ceil((oldestInDay + ONE_DAY_MS - now) / 1000);
    throw tooManyRequests("手动刷新已达每日上限（24 次）", retryAfterSec);
  }
  manualRefreshTimestamps.push(now);
}

function getWeatherControlStatus(now = Date.now()) {
  const quota = getManualRefreshQuota(now);
  const riskEnabled = isRiskShortTtlEnabled(now);
  const risk = isRiskWeatherData(weatherCache.data);
  return {
    manualRefresh: quota,
    riskShortTtl: {
      enabled: riskEnabled,
      autoDisableAt: riskEnabled ? new Date(riskShortTtlUntilMs).toISOString() : "",
      durationMs: RISK_SHORT_TTL_DURATION_MS,
      riskTtlMs: RISK_CACHE_TTL_MS,
      baseTtlMs: BASE_CACHE_TTL_MS,
      riskWeatherHit: risk.hit,
      riskReason: risk.reason
    },
    last24hRequestCount: getLast24hRequestCount()
  };
}

function resolveCacheTtlMs(data, now = Date.now()) {
  const riskEnabled = isRiskShortTtlEnabled(now);
  const risk = isRiskWeatherData(data);
  if (riskEnabled && risk.hit) {
    return RISK_CACHE_TTL_MS;
  }
  return BASE_CACHE_TTL_MS;
}

async function requestAmapWeather() {
  const weatherKey = config.amapWeatherKey || config.amapJsKey;
  if (!weatherKey) {
    throw serviceUnavailable("天气服务未配置 AMAP_WEATHER_KEY");
  }
  const url = new URL("https://restapi.amap.com/v3/weather/weatherInfo");
  url.searchParams.set("key", weatherKey);
  url.searchParams.set("city", config.amapWeatherCity);
  url.searchParams.set("extensions", "base");
  url.searchParams.set("output", "JSON");
  recordWeatherRequest();

  const response = await fetch(url.toString(), {
    method: "GET",
    signal: AbortSignal.timeout(5000),
    headers: {
      "Accept": "application/json"
    }
  });
  if (!response.ok) {
    throw serviceUnavailable(`天气服务请求失败：HTTP_${response.status}`);
  }
  const payload = await response.json();
  if (String(payload.status) !== "1") {
    const detail = String(payload.info || payload.infocode || "未知错误");
    throw serviceUnavailable(`天气服务返回异常：${detail}`);
  }
  const live = Array.isArray(payload.lives) ? payload.lives[0] : null;
  if (!live) {
    throw serviceUnavailable("天气服务未返回实况数据");
  }
  return normalizeLiveWeather(live);
}

async function refreshWeatherCache() {
  const now = Date.now();
  const data = await requestAmapWeather();
  const ttlMs = resolveCacheTtlMs(data, now);
  const nextData = {
    ...data,
    ttlMs
  };
  weatherCache = {
    data: nextData,
    expiresAt: now + ttlMs
  };
  return nextData;
}

function withControl(data, extra = {}) {
  return {
    ...data,
    ...extra,
    nextUpdateAt: weatherCache.expiresAt > 0 ? new Date(weatherCache.expiresAt).toISOString() : "",
    control: getWeatherControlStatus()
  };
}

async function getCurrentWeather() {
  const now = Date.now();
  if (weatherCache.data && weatherCache.expiresAt > now) {
    return withControl(weatherCache.data, {
      cacheHit: true
    });
  }
  if (!inflightPromise) {
    inflightPromise = refreshWeatherCache()
      .finally(() => {
        inflightPromise = null;
      });
  }
  try {
    const data = await inflightPromise;
    return withControl(data, {
      cacheHit: false
    });
  } catch (error) {
    if (weatherCache.data) {
      return withControl(weatherCache.data, {
        stale: true,
        cacheHit: true
      });
    }
    throw error;
  }
}

async function forceRefreshWeather() {
  if (inflightPromise) {
    const existing = await inflightPromise;
    return withControl(existing, {
      cacheHit: false,
      forceRefreshJoined: true
    });
  }
  consumeManualRefreshQuota();
  inflightPromise = refreshWeatherCache()
    .finally(() => {
      inflightPromise = null;
    });
  const data = await inflightPromise;
  return withControl(data, {
    cacheHit: false,
    forceRefresh: true
  });
}

function setRiskShortTtlEnabled(enabled) {
  if (enabled) {
    riskShortTtlUntilMs = Date.now() + RISK_SHORT_TTL_DURATION_MS;
  } else {
    riskShortTtlUntilMs = 0;
  }
  return getWeatherControlStatus();
}

module.exports = {
  getCurrentWeather,
  forceRefreshWeather,
  setRiskShortTtlEnabled,
  getWeatherControlStatus
};
