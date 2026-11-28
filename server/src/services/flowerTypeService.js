// 花种字典服务：维护花种主键、展示名、别名与启用状态。
const { getDb } = require("../db");

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  error.code = "BAD_REQUEST";
  return error;
}

function notFound(message) {
  const error = new Error(message);
  error.status = 404;
  error.code = "NOT_FOUND";
  return error;
}

function normalizeAliases(rawAliases) {
  const input = Array.isArray(rawAliases)
    ? rawAliases
    : JSON.parse(typeof rawAliases === "string" && rawAliases.trim() ? rawAliases : "[]");

  return JSON.stringify(
    Array.from(new Set(input
      .map((alias) => String(alias || "").trim())
      .filter(Boolean)))
  );
}

function normalizeProfile(profile) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) throw badRequest("profile must be an object");
  const { startShiftDays, durationScale } = profile;
  if (Object.keys(profile).some(key => !["startShiftDays", "durationScale"].includes(key))
    || (startShiftDays !== undefined && (!Number.isFinite(startShiftDays) || Math.abs(startShiftDays) > 90))
    || (durationScale !== undefined && (!Number.isFinite(durationScale) || durationScale < 0.1 || durationScale > 5))) {
    throw badRequest("Invalid phenology profile");
  }
  return JSON.stringify(profile);
}

function normalizeFeatured(value, fallback = 0) {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw badRequest("isFeatured must be boolean");
  return Number(value);
}

function mapFlowerType(row) {
  return {
    id: row.id,
    typeKey: row.type_key,
    label: row.label,
    color: row.color || "",
    aliases: JSON.parse(row.aliases_json || "[]"),
    isActive: Boolean(row.is_active),
    isFeatured: Boolean(row.is_featured),
    profile: JSON.parse(row.profile_json || "{}"),
    sortOrder: row.sort_order || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function listFlowerTypes({ includeInactive = true } = {}) {
  const db = getDb();
  const rows = includeInactive
    ? db.prepare("SELECT * FROM flower_types ORDER BY is_active DESC, sort_order ASC, id ASC").all()
    : db.prepare("SELECT * FROM flower_types WHERE is_active = 1 ORDER BY sort_order ASC, id ASC").all();
  return rows.map(mapFlowerType);
}

function createFlowerType({ body }) {
  const db = getDb();
  const typeKey = String(body.typeKey || "").trim();
  const label = String(body.label || "").trim();
  if (!typeKey) throw badRequest("typeKey is required");
  if (!/^[a-z0-9-_]{2,40}$/i.test(typeKey)) {
    throw badRequest("typeKey format invalid (2-40 chars, letters/numbers/-/_)");
  }
  if (!label) throw badRequest("label is required");
  const now = new Date().toISOString();
  const result = db.prepare(`
    INSERT INTO flower_types (
      type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at, is_featured, profile_json
    ) VALUES (
      @type_key, @label, @color, @aliases_json, @is_active, @sort_order, @created_at, @updated_at, @is_featured, @profile_json
    )
  `).run({
    type_key: typeKey,
    label,
    color: String(body.color || "").trim(),
    aliases_json: normalizeAliases(body.aliases),
    is_active: body.isActive === undefined ? 1 : (body.isActive ? 1 : 0),
    is_featured: normalizeFeatured(body.isFeatured),
    profile_json: normalizeProfile(body.profile === undefined ? {} : body.profile),
    sort_order: Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 0,
    created_at: now,
    updated_at: now
  });
  return mapFlowerType(db.prepare("SELECT * FROM flower_types WHERE id = ?").get(result.lastInsertRowid));
}

function updateFlowerType({ id, body }) {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM flower_types WHERE id = ?").get(id);
  if (!existing) throw notFound("flower type not found");
  const nextTypeKey = String(body.typeKey ?? existing.type_key).trim();
  if (!nextTypeKey) throw badRequest("typeKey is required");
  if (!/^[a-z0-9-_]{2,40}$/i.test(nextTypeKey)) {
    throw badRequest("typeKey format invalid (2-40 chars, letters/numbers/-/_)");
  }
  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare(`
    UPDATE flower_types
    SET
      type_key = @type_key,
      label = @label,
      color = @color,
      aliases_json = @aliases_json,
      is_active = @is_active,
      is_featured = @is_featured,
      profile_json = @profile_json,
      sort_order = @sort_order,
      updated_at = @updated_at
    WHERE id = @id
  `).run({
    id,
    type_key: nextTypeKey,
    label: String(body.label ?? existing.label).trim(),
    color: String(body.color ?? existing.color ?? "").trim(),
    aliases_json: body.aliases === undefined ? (existing.aliases_json || "[]") : normalizeAliases(body.aliases),
    is_active: body.isActive === undefined ? existing.is_active : (body.isActive ? 1 : 0),
    is_featured: normalizeFeatured(body.isFeatured, existing.is_featured),
    profile_json: body.profile === undefined ? existing.profile_json : normalizeProfile(body.profile),
    sort_order: body.sortOrder === undefined ? (existing.sort_order || 0) : Number(body.sortOrder) || 0,
    updated_at: now
  });
    if (nextTypeKey !== String(existing.type_key || "").trim()) {
      db.prepare("UPDATE flowers SET type = ?, updated_at = ? WHERE type = ?").run(nextTypeKey, now, existing.type_key);
      db.prepare("UPDATE submissions SET type = ? WHERE type = ?").run(nextTypeKey, existing.type_key);
    }
  });
  tx();
  return mapFlowerType(db.prepare("SELECT * FROM flower_types WHERE id = ?").get(id));
}

function deleteFlowerType({ id }) {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM flower_types WHERE id = ?").get(id);
  if (!existing) throw notFound("flower type not found");
  const key = String(existing.type_key || "").trim();
  if (key) {
    const activeFlowersCount = Number(db.prepare("SELECT COUNT(*) AS count FROM flowers WHERE type = ? AND COALESCE(deleted_at, '') = ''").get(key).count) || 0;
    const activeSubmissionsCount = Number(db.prepare("SELECT COUNT(*) AS count FROM submissions WHERE type = ? AND review_status != 'deleted'").get(key).count) || 0;
    if (activeFlowersCount > 0 || activeSubmissionsCount > 0) {
      throw badRequest("flower type is in use; deactivate it instead of deleting");
    }
  }
  db.prepare("DELETE FROM flower_types WHERE id = ?").run(id);
  return mapFlowerType(existing);
}

module.exports = {
  listFlowerTypes,
  createFlowerType,
  updateFlowerType,
  deleteFlowerType
};
