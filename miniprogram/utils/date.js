function getCurrentMonth() {
  return new Date().getMonth() + 1;
}

function buildLocalDate(match) {
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4] || 0);
  const minute = Number(match[5] || 0);
  const second = Number(match[6] || 0);
  const date = new Date(year, month - 1, day, hour, minute, second);
  return Number.isNaN(date.getTime()) ? null : date;
}

function buildOffsetDate(match) {
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] || 0);
  const millisecond = Number((match[7] || "").padEnd(3, "0").slice(0, 3));
  const timezone = match[8] || "Z";
  let timestamp = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);

  if (timezone !== "Z") {
    const offsetMatch = timezone.match(/^([+-])(\d{2}):?(\d{2})$/);
    if (!offsetMatch) return null;
    const direction = offsetMatch[1] === "+" ? 1 : -1;
    const offsetMinutes = direction * ((Number(offsetMatch[2]) * 60) + Number(offsetMatch[3]));
    timestamp -= offsetMinutes * 60 * 1000;
  }

  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseSafeDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const text = String(value).trim();
  if (!text) return null;

  const localDateTime = text.match(/^(\d{4})[-/](\d{2})[-/](\d{2})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (localDateTime) {
    return buildLocalDate(localDateTime);
  }

  const localIsoDateTime = text.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (localIsoDateTime) {
    return buildLocalDate(localIsoDateTime);
  }

  const offsetIsoDateTime = text.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})$/);
  if (offsetIsoDateTime) {
    return buildOffsetDate(offsetIsoDateTime);
  }

  return null;
}

function formatDateTime(value) {
  if (!value) return "时间待补充";
  const date = parseSafeDate(value);
  if (!date) return "时间格式待校验";
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getFreshnessText(value) {
  if (!value) return "时间待补充";
  const date = parseSafeDate(value);
  if (!date) return "时间格式待校验";
  const diffHours = Math.max(0, (Date.now() - date.getTime()) / (60 * 60 * 1000));
  if (diffHours <= 24) return "24小时内记录";
  if (diffHours <= 72) return "3天内记录";
  if (diffHours <= 24 * 7) return "7天内记录";
  if (diffHours <= 24 * 30) return "30天内记录";
  return "较早记录";
}

module.exports = {
  formatDateTime,
  getCurrentMonth,
  getFreshnessText,
  parseSafeDate
};
