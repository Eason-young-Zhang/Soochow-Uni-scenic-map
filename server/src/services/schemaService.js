// Legacy compatibility is invoked only by the explicit, transactional upgrade.
function tableExists(targetDb, tableName) {
  const row = targetDb
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName);
  return Boolean(row);
}

function ensureColumn(targetDb, tableName, columnName, columnSql) {
  if (!tableExists(targetDb, tableName)) {
    return;
  }
  const columns = targetDb.prepare(`PRAGMA table_info(${tableName})`).all();
  if (!columns.some((column) => column.name === columnName)) {
    targetDb.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnSql}`);
  }
}

function ensureSchema(targetDb) {
  ensureColumn(targetDb, "flowers", "marker_color", "marker_color TEXT DEFAULT ''");
  ensureColumn(targetDb, "flowers", "dominant_color", "dominant_color TEXT DEFAULT ''");
  ensureColumn(targetDb, "flower_images", "marker_url", "marker_url TEXT DEFAULT ''");
  ensureColumn(targetDb, "flower_images", "card_url", "card_url TEXT DEFAULT ''");
  ensureColumn(targetDb, "submission_images", "marker_url", "marker_url TEXT DEFAULT ''");
  ensureColumn(targetDb, "submission_images", "card_url", "card_url TEXT DEFAULT ''");
  ensureColumn(targetDb, "submission_images", "original_name", "original_name TEXT DEFAULT ''");
  ensureColumn(targetDb, "flowers", "flower_tags_json", "flower_tags_json TEXT DEFAULT '[]'");
  ensureColumn(targetDb, "flowers", "deleted_at", "deleted_at TEXT DEFAULT ''");
  ensureColumn(targetDb, "flowers", "bloom_days", "bloom_days INTEGER NOT NULL DEFAULT 30");
  ensureColumn(targetDb, "flowers", "submission_id", "submission_id INTEGER");
  ensureColumn(targetDb, "submissions", "flower_tags_json", "flower_tags_json TEXT DEFAULT '[]'");
  ensureColumn(targetDb, "submissions", "deleted_at", "deleted_at TEXT DEFAULT ''");
  ensureColumn(targetDb, "submissions", "approved_flower_id", "approved_flower_id INTEGER");
  // Link repair is explicit; opening a database must not silently choose business associations.
  if (tableExists(targetDb, "flowers")) {
    targetDb.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_flowers_submission_id_unique ON flowers(submission_id) WHERE submission_id IS NOT NULL");
  }
  if (tableExists(targetDb, "submissions")) {
    targetDb.exec("CREATE INDEX IF NOT EXISTS idx_submissions_approved_flower_id ON submissions(approved_flower_id) WHERE approved_flower_id IS NOT NULL");
  }
  if (tableExists(targetDb, "submission_images")) {
    targetDb.exec("CREATE INDEX IF NOT EXISTS idx_submission_images_submission_id ON submission_images(submission_id)");
    targetDb.exec("CREATE INDEX IF NOT EXISTS idx_submission_images_primary ON submission_images(submission_id, is_primary DESC, sort_order ASC, id ASC)");
  }
  backfillBloomDays(targetDb);
}

function estimateBloomDays(row) {
  try {
    const months = JSON.parse(row.months_json || "[]");
    if (Array.isArray(months) && months.length) {
      return Math.max(7, Math.min(180, months.length * 30));
    }
  } catch (error) {
    // fall through to text heuristic
  }
  const period = String(row.period || "");
  if (period.includes("上旬至中旬") || period.includes("中旬至下旬") || period.includes("上旬到中旬")) {
    return 20;
  }
  if (period.includes("上旬至下旬") || period.includes("上旬到下旬")) {
    return 30;
  }
  return 30;
}

function backfillBloomDays(targetDb) {
  if (!tableExists(targetDb, "flowers")) return;
  const rows = targetDb
    .prepare("SELECT id, period, months_json, bloom_days FROM flowers")
    .all();
  const update = targetDb.prepare("UPDATE flowers SET bloom_days = @bloom_days WHERE id = @id");
  const tx = targetDb.transaction((items) => {
    items.forEach((row) => {
      if (Number(row.bloom_days) > 0) return;
      update.run({ id: row.id, bloom_days: estimateBloomDays(row) });
    });
  });
  tx(rows);
}


module.exports = { ensureSchema };
