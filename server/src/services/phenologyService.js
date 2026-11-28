// 花期预测服务：基于花期月份、花期天数、人工状态与当前天气生成可解释预测结果。
const config = require("../config");

const DAY_MS = 24 * 60 * 60 * 1000;
const RISK_WEATHER_KEYWORDS = ["雨", "雷", "雪", "冰雹", "暴风"];
const STATUS_INDEX = {
  "含苞": 0,
  "初放": 1,
  "盛开": 2,
  "渐谢": 3,
  "可能已凋谢": 4
};
const STATUS_BY_INDEX = ["含苞", "初放", "盛开", "渐谢", "可能已凋谢"];
const TYPE_PROFILE = {
  sakura: { startShiftDays: 0, durationScale: 1.0 },
  plum: { startShiftDays: -10, durationScale: 0.9 },
  osmanthus: { startShiftDays: 6, durationScale: 0.85 },
  crabapple: { startShiftDays: -4, durationScale: 0.95 },
  magnolia: { startShiftDays: -6, durationScale: 0.9 }
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeMonthList(rawMonths) {
  const list = Array.isArray(rawMonths) ? rawMonths : [];
  return Array.from(new Set(list
    .map((month) => Number(month))
    .filter((month) => Number.isInteger(month) && month >= 1 && month <= 12)));
}

function orderSeasonMonths(months) {
  if (!months.length) return [];
  const sorted = [...months].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted;
  let maxGap = -1;
  let breakIndex = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    const current = sorted[i];
    const next = i === sorted.length - 1 ? sorted[0] + 12 : sorted[i + 1];
    const gap = next - current;
    if (gap > maxGap) {
      maxGap = gap;
      breakIndex = i;
    }
  }
  const startIndex = (breakIndex + 1) % sorted.length;
  return [...sorted.slice(startIndex), ...sorted.slice(0, startIndex)];
}

function parseWindPower(rawWindPower) {
  const text = String(rawWindPower || "").trim();
  if (!text) return 0;
  const matched = text.match(/(\d+)/);
  if (!matched) return 0;
  const level = Number(matched[1]);
  return Number.isFinite(level) ? level : 0;
}

function detectRiskWeather(weather) {
  if (!weather || typeof weather !== "object") return { hit: false, reason: "", windLevel: 0 };
  const weatherText = String(weather.weather || "");
  if (RISK_WEATHER_KEYWORDS.some((keyword) => weatherText.includes(keyword))) {
    return { hit: true, reason: "rain_or_storm", windLevel: parseWindPower(weather.windPower) };
  }
  const windLevel = parseWindPower(weather.windPower);
  if (windLevel >= 5) {
    return { hit: true, reason: "wind_level_high", windLevel };
  }
  return { hit: false, reason: "", windLevel };
}

function computeSeasonWindow(orderedMonths, bloomDays, now, profile = {}) {
  const fallbackDuration = Math.max(20, orderedMonths.length * 30);
  const scale = Number.isFinite(Number(profile.durationScale)) ? Number(profile.durationScale) : 1;
  const startShiftDays = Number.isFinite(Number(profile.startShiftDays)) ? Number(profile.startShiftDays) : 0;
  const durationDays = clamp(Math.round((Number.isFinite(Number(bloomDays)) ? Number(bloomDays) : fallbackDuration) * scale), 7, 220);
  const year = now.getFullYear();
  const startMonth = orderedMonths[0];
  const candidates = [year - 1, year, year + 1].map((candidateYear) => {
    const start = new Date(new Date(candidateYear, startMonth - 1, 1).getTime() + startShiftDays * DAY_MS);
    const end = new Date(start.getTime() + durationDays * DAY_MS);
    const mid = new Date((start.getTime() + end.getTime()) / 2);
    return { start, end, mid, durationDays };
  });
  candidates.sort((a, b) => Math.abs(a.mid.getTime() - now.getTime()) - Math.abs(b.mid.getTime() - now.getTime()));
  return candidates[0];
}

function deriveStatusByWindow(now, window, options = {}) {
  const nowMs = now.getTime();
  const startMs = window.start.getTime();
  const endMs = window.end.getTime();
  const preheatMs = clamp(Number(options.preheatDays) || 15, 1, 60) * DAY_MS;
  const cooldownMs = clamp(Number(options.cooldownDays) || 20, 1, 90) * DAY_MS;
  const peakStartRatio = clamp(Number(options.peakStartRatio) || 0.2, 0.05, 0.45);
  const peakEndRatio = clamp(Number(options.peakEndRatio) || 0.72, 0.5, 0.95);
  if (nowMs < startMs - preheatMs) {
    return "含苞";
  }
  if (nowMs > endMs + cooldownMs) {
    return "可能已凋谢";
  }
  if (nowMs >= endMs) {
    return "渐谢";
  }
  const ratio = clamp((nowMs - startMs) / Math.max(1, endMs - startMs), 0, 1);
  if (ratio < peakStartRatio) return "初放";
  if (ratio < peakEndRatio) return "盛开";
  return "渐谢";
}

function calcConfidence({ months, weather, userStatus, predictedStatus, now, updatedAt, ageDecayDays }) {
  let confidence = 0.76;
  if (!months.length) confidence -= 0.22;
  if (!weather) confidence -= 0.08;
  const user = String(userStatus || "").trim();
  if (user) {
    if (user === predictedStatus) confidence += 0.10;
    else confidence -= 0.06;
  }
  if (updatedAt && now instanceof Date) {
    const updated = new Date(updatedAt);
    if (!Number.isNaN(updated.getTime())) {
      const staleDays = (now.getTime() - updated.getTime()) / DAY_MS;
      const decayDays = Math.max(3, Number(ageDecayDays) || 14);
      if (staleDays > decayDays) {
        confidence -= 0.08;
      }
      if (staleDays > decayDays * 2) {
        confidence -= 0.06;
      }
    }
  }
  return Number(clamp(confidence, 0.35, 0.95).toFixed(2));
}

function statusToIndex(status) {
  return Number.isFinite(STATUS_INDEX[status]) ? STATUS_INDEX[status] : STATUS_INDEX["渐谢"];
}

function indexToStatus(index) {
  const bounded = clamp(Math.round(index), 0, STATUS_BY_INDEX.length - 1);
  return STATUS_BY_INDEX[bounded];
}

function applyUserStatusBias(predictedStatus, userStatus) {
  const user = String(userStatus || "").trim();
  if (!user || !Number.isFinite(STATUS_INDEX[user])) return predictedStatus;
  const predictedIndex = statusToIndex(predictedStatus);
  const userIndex = statusToIndex(user);
  if (Math.abs(userIndex - predictedIndex) <= 1) {
    const mixed = Math.round((predictedIndex * 2 + userIndex) / 3);
    return indexToStatus(mixed);
  }
  return predictedStatus;
}

function buildForecastDays({ now, days, window, options, baseConfidence, weatherOverride, fixedStatus }) {
  const result = [];
  for (let i = 0; i < days; i += 1) {
    const date = new Date(now.getTime() + i * DAY_MS);
    const dailyStatus = weatherOverride
      ? fixedStatus
      : deriveStatusByWindow(date, window, options);
    const confidence = Number(clamp(baseConfidence - i * 0.02, 0.3, 0.95).toFixed(2));
    result.push({
      date: toIsoDate(date),
      status: dailyStatus,
      confidence
    });
  }
  return result;
}

function toIsoDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function computeFlowerPhenology({ flower, weather, now = new Date() }) {
  const options = {
    preheatDays: config.phenologyPreheatDays,
    cooldownDays: config.phenologyCooldownDays,
    peakStartRatio: config.phenologyPeakStartRatio,
    peakEndRatio: config.phenologyPeakEndRatio
  };
  const forecastDaysCount = config.phenologyForecastDays;
  const ageDecayDays = config.phenologyAgeDecayDays;
  const months = orderSeasonMonths(normalizeMonthList(flower && flower.months));
  const bloomDays = Number(flower && flower.bloomDays) || 0;
  const typeKey = String(flower && flower.type || "").trim().toLowerCase();
  const profile = flower?.phenologyProfile || TYPE_PROFILE[typeKey === "begonia" ? "crabapple" : typeKey] || {};
  const userStatus = String(flower && flower.status || "").trim();
  const updatedAt = String(flower && (flower.updatedAt || flower.createdAt) || "").trim();
  const riskWeather = detectRiskWeather(weather);

  if (riskWeather.hit) {
    const forecast = buildForecastDays({
      now,
      days: forecastDaysCount,
      window: null,
      options,
      baseConfidence: 0.9,
      weatherOverride: true,
      fixedStatus: "可能已凋谢"
    });
    return {
      version: "v2",
      predictedStatus: "可能已凋谢",
      predictedLabel: "可能已凋谢！",
      weatherOverride: true,
      alertText: "天气影响：可能已凋谢！",
      confidence: 0.9,
      reasonCodes: [riskWeather.reason, "weather_override"],
      reasonText: riskWeather.reason === "wind_level_high" ? "当前风力较大，花况可能快速衰减" : "当前存在降雨/风暴天气，花况可能快速衰减",
      score: {
        base: 0.76,
        weatherPenalty: -0.45,
        agePenalty: 0,
        statusBonus: 0
      },
      timeline: {
        estimatedStartDate: "",
        estimatedPeakDate: "",
        estimatedEndDate: "",
        forecastDays: forecast
      },
      computedAt: now.toISOString()
    };
  }

  if (!months.length) {
    const fallbackStatus = userStatus || "未知";
    const forecast = buildForecastDays({
      now,
      days: forecastDaysCount,
      window: null,
      options,
      baseConfidence: 0.42,
      weatherOverride: true,
      fixedStatus: fallbackStatus
    });
    return {
      version: "v2",
      predictedStatus: fallbackStatus,
      predictedLabel: fallbackStatus,
      weatherOverride: false,
      alertText: "",
      confidence: 0.42,
      reasonCodes: ["months_missing"],
      reasonText: "缺少花期月份数据，已退回人工状态参考",
      score: {
        base: 0.42,
        weatherPenalty: 0,
        agePenalty: 0,
        statusBonus: userStatus ? 0.08 : 0
      },
      timeline: {
        estimatedStartDate: "",
        estimatedPeakDate: "",
        estimatedEndDate: "",
        forecastDays: forecast
      },
      computedAt: now.toISOString()
    };
  }

  const window = computeSeasonWindow(months, bloomDays, now, profile);
  const baseStatus = deriveStatusByWindow(now, window, options);
  const predictedStatus = applyUserStatusBias(baseStatus, userStatus);
  const peakDate = new Date(window.start.getTime() + window.durationDays * DAY_MS * 0.45);
  const confidence = calcConfidence({
    months,
    weather,
    userStatus,
    predictedStatus,
    now,
    updatedAt,
    ageDecayDays
  });
  const staleDays = updatedAt ? Math.max(0, Math.round((now.getTime() - new Date(updatedAt).getTime()) / DAY_MS)) : 0;
  const agePenalty = staleDays > ageDecayDays ? -0.08 : 0;
  const statusBonus = userStatus && userStatus === predictedStatus ? 0.1 : (userStatus ? -0.06 : 0);
  const forecast = buildForecastDays({
    now,
    days: forecastDaysCount,
    window,
    options,
    baseConfidence: confidence,
    weatherOverride: false,
    fixedStatus: ""
  });

  return {
    version: "v2",
    predictedStatus,
    predictedLabel: predictedStatus,
    weatherOverride: false,
    alertText: "",
    confidence,
    reasonCodes: ["season_window", userStatus ? "user_status_bias" : "user_status_missing", staleDays > ageDecayDays ? "age_decay" : "age_fresh"],
    reasonText: userStatus
      ? `基于花期窗口推断，已结合人工状态“${userStatus}”校准`
      : "基于花期月份与花期天数窗口推断",
    score: {
      base: 0.76,
      weatherPenalty: 0,
      agePenalty,
      statusBonus
    },
    timeline: {
      estimatedStartDate: toIsoDate(window.start),
      estimatedPeakDate: toIsoDate(peakDate),
      estimatedEndDate: toIsoDate(window.end),
      forecastDays: forecast
    },
    computedAt: now.toISOString()
  };
}

module.exports = {
  computeFlowerPhenology
};
