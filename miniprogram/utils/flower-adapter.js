const { FALLBACK_FLOWER_TYPES } = require("./constants");
const { toAbsoluteUrl } = require("./request");

const fallbackTypeMap = FALLBACK_FLOWER_TYPES.reduce((map, item) => {
  map[item.typeKey] = item;
  return map;
}, {});

function safeJsonParse(value, fallback) {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null || value === "") return fallback;
  try {
    const parsed = JSON.parse(value);
    return parsed === undefined || parsed === null ? fallback : parsed;
  } catch (error) {
    return fallback;
  }
}

function normalizeString(value, fallback) {
  const text = String(value === undefined || value === null ? "" : value).trim();
  return text || fallback || "";
}

function normalizeNumber(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeTags(rawTags, type, customType) {
  const parsed = safeJsonParse(rawTags, []);
  const tags = Array.isArray(parsed) ? parsed : [];
  const merged = [type, customType].concat(tags)
    .map((tag) => normalizeString(tag, ""))
    .filter(Boolean);
  return Array.from(new Set(merged));
}

function normalizeMonths(rawMonths, period) {
  const parsed = safeJsonParse(rawMonths, []);
  const months = Array.isArray(parsed)
    ? parsed.map((month) => Number(month)).filter((month) => Number.isInteger(month) && month >= 1 && month <= 12)
    : [];
  if (months.length) return Array.from(new Set(months)).sort((a, b) => a - b);

  const match = String(period || "").match(/([1-9]|1[0-2])\s*月/);
  if (match) return [Number(match[1])];
  return [];
}

function normalizeImageEntry(image) {
  if (!image) return null;
  if (typeof image === "string") {
    const url = toAbsoluteUrl(image);
    return url ? { imageUrl: url, thumbnailUrl: url, cardUrl: url, markerUrl: url } : null;
  }
  const imageUrl = toAbsoluteUrl(image.imageUrl || image.coverImageUrl || image.cardUrl || image.thumbnailUrl || "");
  const thumbnailUrl = toAbsoluteUrl(image.thumbnailUrl || image.cardUrl || image.imageUrl || "");
  const cardUrl = toAbsoluteUrl(image.cardUrl || image.thumbnailUrl || image.imageUrl || "");
  const markerUrl = toAbsoluteUrl(image.markerUrl || image.thumbnailUrl || image.cardUrl || image.imageUrl || "");
  if (!imageUrl && !thumbnailUrl && !cardUrl && !markerUrl) return null;
  return {
    id: image.id || "",
    imageUrl: imageUrl || cardUrl || thumbnailUrl || markerUrl,
    thumbnailUrl: thumbnailUrl || cardUrl || imageUrl || markerUrl,
    cardUrl: cardUrl || thumbnailUrl || imageUrl || markerUrl,
    markerUrl: markerUrl || thumbnailUrl || cardUrl || imageUrl,
    isThumbnail: Boolean(image.isThumbnail)
  };
}

function normalizeImages(item) {
  const rawGallery = Array.isArray(item.galleryImages) ? item.galleryImages : item.images;
  const gallery = Array.isArray(rawGallery)
    ? rawGallery.map(normalizeImageEntry).filter(Boolean)
    : [];
  const cover = normalizeImageEntry({
    imageUrl: item.coverImageUrl || item.imageUrl,
    thumbnailUrl: item.thumbnailUrl,
    markerUrl: item.markerUrl,
    cardUrl: item.cardUrl
  });
  const merged = cover ? [cover].concat(gallery) : gallery;
  const seen = new Set();
  return merged.filter((image) => {
    const key = image.imageUrl || image.cardUrl || image.thumbnailUrl || image.markerUrl;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getPhenologySummary(phenology) {
  if (!phenology || typeof phenology !== "object") {
    return {
      predictedText: "",
      timelineText: "",
      forecastText: ""
    };
  }
  const predictedText = normalizeString(phenology.predictedLabel || phenology.predictedStatus, "");
  const timeline = phenology.timeline && typeof phenology.timeline === "object" ? phenology.timeline : null;
  const start = timeline ? normalizeString(timeline.estimatedStartDate, "") : "";
  const end = timeline ? normalizeString(timeline.estimatedEndDate, "") : "";
  const timelineText = start && end ? `${start} ~ ${end}` : (start || end);
  const forecastDays = timeline && Array.isArray(timeline.forecastDays) ? timeline.forecastDays : [];
  const forecastText = forecastDays.slice(0, 7).map((entry) => {
    const rawDate = normalizeString(entry && entry.date, "");
    const date = rawDate.length >= 10 ? rawDate.slice(5, 10) : rawDate;
    const status = normalizeString(entry && (entry.label || entry.status), "未知");
    return `${date}:${status}`;
  }).filter(Boolean).join(" · ");
  return {
    predictedText,
    timelineText,
    forecastText
  };
}

function normalizeFlower(item) {
  const source = item || {};
  const longitude = normalizeNumber(source.lng);
  const latitude = normalizeNumber(source.lat);
  const type = normalizeString(source.type, "other");
  const customType = normalizeString(source.customType, "");
  const typeInfo = fallbackTypeMap[type] || fallbackTypeMap.other;
  const images = normalizeImages(source);
  const months = normalizeMonths(source.months || source.month, source.period);
  const updatedAt = normalizeString(source.updatedAt, "");
  const createdAt = normalizeString(source.createdAt, "");
  const phenology = source.phenology && typeof source.phenology === "object" ? source.phenology : null;

  return {
    id: Number(source.id),
    name: normalizeString(source.name, typeInfo.label || "未命名花点"),
    type,
    typeLabel: typeInfo.label || type,
    customType,
    status: normalizeString(source.status, "状态待补充"),
    period: normalizeString(source.period, months.length ? `${months.join("、")}月` : "花期待补充"),
    bloomDays: Number(source.bloomDays) || 0,
    locationText: normalizeString(source.locationText, "位置待补充"),
    note: normalizeString(source.note, "暂无补充说明"),
    longitude,
    latitude,
    lng: longitude,
    lat: latitude,
    months,
    monthText: months.length ? months.map((month) => `${month}月`).join("、") : "月份待补充",
    flowerTags: normalizeTags(source.flowerTags, type, customType),
    images,
    imageUrls: images.map((image) => image.imageUrl).filter(Boolean),
    coverImageUrl: images[0] ? images[0].imageUrl : "",
    cardUrl: images[0] ? images[0].cardUrl : "",
    thumbnailUrl: images[0] ? images[0].thumbnailUrl : "",
    markerUrl: images[0] ? images[0].markerUrl : "",
    markerColor: normalizeString(source.markerColor || source.dominantColor || typeInfo.color, "#d48a96"),
    dominantColor: normalizeString(source.dominantColor, ""),
    sourceKind: normalizeString(source.sourceKind, "seed"),
    reviewStatus: normalizeString(source.reviewStatus, ""),
    locationSource: normalizeString(source.locationSource, "seed"),
    submissionId: source.submissionId || null,
    deletedAt: normalizeString(source.deletedAt, ""),
    createdAt,
    updatedAt,
    recordTime: updatedAt || createdAt,
    phenology,
    phenologySummary: getPhenologySummary(phenology),
    isMappable: Number.isFinite(longitude) && Math.abs(longitude) <= 180
      && Number.isFinite(latitude) && Math.abs(latitude) <= 90
  };
}

function normalizeFlowers(items) {
  return (Array.isArray(items) ? items : [])
    .map(normalizeFlower)
    .filter((item) => item.id && item.isMappable && !item.deletedAt);
}

module.exports = {
  normalizeFlower,
  normalizeFlowers,
  normalizeMonths,
  normalizeTags
};
