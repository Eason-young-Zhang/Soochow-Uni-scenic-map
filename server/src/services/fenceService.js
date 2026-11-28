// 围栏服务：负责校区围栏点位数据的校验、持久化与映射输出。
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

function parsePolygon(rawPolygon) {
  const input = Array.isArray(rawPolygon)
    ? rawPolygon
    : JSON.parse(typeof rawPolygon === "string" && rawPolygon.trim() ? rawPolygon : "[]");

  const polygon = input.map((point) => {
    if (!Array.isArray(point) || point.length < 2) {
      throw badRequest("polygon must be an array of [lng, lat]");
    }
    const lng = Number(point[0]);
    const lat = Number(point[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
      throw badRequest("polygon coordinates must be valid numbers");
    }
    return [lng, lat];
  });

  if (polygon.length < 3) {
    throw badRequest("polygon must contain at least 3 points");
  }

  return JSON.stringify(polygon);
}

function listFences() {
  const rows = getDb()
    .prepare("SELECT * FROM campus_fences WHERE is_active = 1 ORDER BY id ASC")
    .all();

  return rows.map((row) => ({
    id: row.id,
    campusKey: row.campus_key,
    campusName: row.campus_name,
    polygon: JSON.parse(row.polygon_json || "[]"),
    isActive: Boolean(row.is_active),
    updatedAt: row.updated_at
  }));
}

function createFence({ body }) {
  const db = getDb();
  const campusKey = String(body.campusKey || "").trim();
  const campusName = String(body.campusName || "").trim();
  if (!campusKey) throw badRequest("campusKey is required");
  if (!campusName) throw badRequest("campusName is required");

  const updatedAt = new Date().toISOString();
  const result = db.prepare(`
    INSERT INTO campus_fences (
      campus_key, campus_name, polygon_json, is_active, updated_at
    ) VALUES (
      @campus_key, @campus_name, @polygon_json, @is_active, @updated_at
    )
  `).run({
    campus_key: campusKey,
    campus_name: campusName,
    polygon_json: parsePolygon(body.polygon),
    is_active: body.isActive === undefined ? 1 : (body.isActive ? 1 : 0),
    updated_at: updatedAt
  });

  const row = db.prepare("SELECT * FROM campus_fences WHERE id = ?").get(result.lastInsertRowid);
  return {
    id: row.id,
    campusKey: row.campus_key,
    campusName: row.campus_name,
    polygon: JSON.parse(row.polygon_json || "[]"),
    isActive: Boolean(row.is_active),
    updatedAt: row.updated_at
  };
}

function updateFence({ id, body }) {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM campus_fences WHERE id = ?").get(id);
  if (!existing) {
    throw notFound("fence not found");
  }

  const updatedAt = new Date().toISOString();
  db.prepare(`
    UPDATE campus_fences
    SET
      campus_key = @campus_key,
      campus_name = @campus_name,
      polygon_json = @polygon_json,
      is_active = @is_active,
      updated_at = @updated_at
    WHERE id = @id
  `).run({
    id,
    campus_key: String(body.campusKey ?? existing.campus_key).trim(),
    campus_name: String(body.campusName ?? existing.campus_name).trim(),
    polygon_json: body.polygon === undefined ? existing.polygon_json : parsePolygon(body.polygon),
    is_active: body.isActive === undefined ? existing.is_active : (body.isActive ? 1 : 0),
    updated_at: updatedAt
  });

  const row = db.prepare("SELECT * FROM campus_fences WHERE id = ?").get(id);
  return {
    id: row.id,
    campusKey: row.campus_key,
    campusName: row.campus_name,
    polygon: JSON.parse(row.polygon_json || "[]"),
    isActive: Boolean(row.is_active),
    updatedAt: row.updated_at
  };
}

function deleteFence({ id }) {
  const db = getDb();
  const existing = db.prepare("SELECT id FROM campus_fences WHERE id = ?").get(id);
  if (!existing) {
    throw notFound("fence not found");
  }
  db.prepare("DELETE FROM campus_fences WHERE id = ?").run(id);
  return { id };
}

module.exports = {
  createFence,
  listFences,
  updateFence,
  deleteFence
};
