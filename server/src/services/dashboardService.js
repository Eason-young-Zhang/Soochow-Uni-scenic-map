// 仪表盘统计服务：聚合数据库核心指标并做短时缓存，降低后台刷新压力。
const { getDb } = require("../db");

const SUMMARY_CACHE_TTL_MS = 60 * 1000;

let summaryCache = {
  expiresAt: 0,
  data: null
};

function toSafeNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function querySummaryFromDb() {
  const db = getDb();
  const row = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM flowers WHERE COALESCE(deleted_at, '') = '') AS flowers_total,
      (SELECT COUNT(*) FROM submissions) AS submissions_total,
      (SELECT COUNT(*) FROM submissions WHERE review_status = 'pending') AS submissions_pending,
      (SELECT COUNT(*) FROM submissions WHERE review_status IN ('approved', 'rejected')) AS submissions_reviewed
  `).get();
  const typeRows = db.prepare(`
    SELECT
      COALESCE(NULLIF(f.type, ''), 'other') AS type_key,
      COALESCE(NULLIF(ft.label, ''), f.type, '未分类') AS type_label,
      COUNT(*) AS type_count
    FROM flowers f
    LEFT JOIN flower_types ft ON ft.type_key = f.type
    WHERE COALESCE(f.deleted_at, '') = ''
    GROUP BY f.type, ft.label
    ORDER BY type_count DESC, type_label ASC
    LIMIT 8
  `).all();
  const recentRows = db.prepare(`
    SELECT id, name, type, created_at
    FROM flowers
    WHERE COALESCE(deleted_at, '') = ''
    ORDER BY datetime(created_at) DESC, id DESC
    LIMIT 6
  `).all();
  const flowerTypeDistribution = (typeRows || []).map((entry) => ({
    typeKey: String(entry.type_key || "other"),
    typeLabel: String(entry.type_label || "未分类"),
    count: toSafeNumber(entry.type_count)
  }));
  const recentFlowers = (recentRows || []).map((entry) => ({
    id: toSafeNumber(entry.id),
    name: String(entry.name || ""),
    type: String(entry.type || ""),
    createdAt: String(entry.created_at || "")
  }));

  return {
    flowersTotal: toSafeNumber(row && row.flowers_total),
    submissionsTotal: toSafeNumber(row && row.submissions_total),
    submissionsPending: toSafeNumber(row && row.submissions_pending),
    submissionsReviewed: toSafeNumber(row && row.submissions_reviewed),
    flowerTypeDistribution,
    recentFlowers,
    updatedAt: new Date().toISOString()
  };
}

function getDashboardSummary() {
  const now = Date.now();
  if (summaryCache.data && summaryCache.expiresAt > now) {
    return summaryCache.data;
  }
  const data = querySummaryFromDb();
  summaryCache = {
    data,
    expiresAt: now + SUMMARY_CACHE_TTL_MS
  };
  return data;
}

function invalidateDashboardSummaryCache() {
  summaryCache = {
    expiresAt: 0,
    data: null
  };
}

module.exports = {
  getDashboardSummary,
  invalidateDashboardSummaryCache
};
