const { badRequest } = require("./errorSkill");

function toTrimmedString(value) {
  const text = String(value || "").trim();
  if (text.length > 2000) throw badRequest("text field exceeds 2000 characters");
  return text;
}

function toNumber(value, fieldName) {
  const parsed = Number(value);
  if (value === undefined || value === null || String(value).trim() === "" || !Number.isFinite(parsed)) {
    throw badRequest(`${fieldName} must be a valid number`);
  }
  if ((fieldName === "lng" && Math.abs(parsed) > 180) || (fieldName === "lat" && Math.abs(parsed) > 90)) throw badRequest(`${fieldName} out of range`);
  return parsed;
}

function normalizeMonth(rawMonth) {
  const month = Number(rawMonth);
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw badRequest("month must be between 1 and 12");
  }
  return month;
}

function normalizeMonthsJson(rawMonth) {
  return JSON.stringify([normalizeMonth(rawMonth)]);
}

function parseTagsInput(rawTags, fallback = []) {
  if (Array.isArray(rawTags)) {
    return rawTags;
  }
  if (typeof rawTags === "string" && rawTags.trim()) {
    return JSON.parse(rawTags);
  }
  return fallback;
}

function normalizeTagsJson(rawTags, fallback = []) {
  let input;
  try { input = parseTagsInput(rawTags, fallback); } catch { throw badRequest("flowerTags must be valid JSON"); }
  if (!Array.isArray(input) || input.length > 20 || input.some(tag => typeof tag !== "string" || tag.length > 100)) throw badRequest("flowerTags must contain at most 20 short text tags");
  return JSON.stringify(
    Array.from(new Set(
      input
        .map((tag) => String(tag || "").trim())
        .filter(Boolean)
    ))
  );
}

function normalizeCreateSubmissionInput(body = {}) {
  const name = toTrimmedString(body.name);
  const type = toTrimmedString(body.type);

  if (!name) throw badRequest("name is required");
  if (!type) throw badRequest("type is required");

  const month = normalizeMonth(body.month);
  const status = toTrimmedString(body.status);

  return {
    name,
    type,
    custom_type: toTrimmedString(body.customType),
    status,
    period: toTrimmedString(body.period) || `${month} 月 · ${status}`.trim(),
    location_text: toTrimmedString(body.locationText),
    note: toTrimmedString(body.note),
    lng: toNumber(body.lng, "lng"),
    lat: toNumber(body.lat, "lat"),
    months_json: JSON.stringify([month]),
    flower_tags_json: normalizeTagsJson(body.flowerTags, [type]),
    location_source: toTrimmedString(body.locationSource) || "manual-map"
  };
}

function normalizeUpdateSubmissionInput(body = {}, existing) {
  return {
    name: toTrimmedString(body.name ?? existing.name),
    type: toTrimmedString(body.type ?? existing.type),
    custom_type: toTrimmedString(body.customType ?? existing.custom_type),
    status: toTrimmedString(body.status ?? existing.status),
    period: toTrimmedString(body.period ?? existing.period),
    location_text: toTrimmedString(body.locationText ?? existing.location_text),
    note: toTrimmedString(body.note ?? existing.note),
    lng: body.lng === undefined ? existing.lng : toNumber(body.lng, "lng"),
    lat: body.lat === undefined ? existing.lat : toNumber(body.lat, "lat"),
    months_json: body.month === undefined ? existing.months_json : normalizeMonthsJson(body.month),
    flower_tags_json: body.flowerTags === undefined
      ? (existing.flower_tags_json || "[]")
      : normalizeTagsJson(body.flowerTags),
    deleted_at: body.deletedAt === undefined ? (existing.deleted_at || "") : toTrimmedString(body.deletedAt),
    location_source: toTrimmedString(body.locationSource ?? existing.location_source) || "manual-map"
  };
}

function normalizeReviewStatus(reviewStatus) {
  const nextStatus = toTrimmedString(reviewStatus);
  if (!["pending", "approved", "rejected", "deleted"].includes(nextStatus)) {
    throw badRequest("reviewStatus must be pending, approved, rejected, or deleted");
  }
  return nextStatus;
}

module.exports = {
  normalizeCreateSubmissionInput,
  normalizeReviewStatus,
  normalizeTagsJson,
  normalizeUpdateSubmissionInput,
  toNumber
};
