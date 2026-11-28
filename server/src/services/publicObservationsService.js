const { getDb } = require("../db");
const { listSubmissionImageRows } = require("../skills/submission/repositorySkill");
const { canReadMedia } = require("./mediaAccessService");

function publicImage(row) {
  return { id: row.id, url: row.image_url, thumbnailUrl: row.thumbnail_url || row.card_url || row.image_url };
}

function observationImages(db, id) {
  return listSubmissionImageRows(db, id).filter(row => canReadMedia(row.image_url)).map(publicImage);
}

function observationCover(db, flowerId) {
  return db.prepare(`SELECT i.* FROM submissions s JOIN submission_images i ON i.submission_id = s.id
    WHERE s.approved_flower_id = ? AND s.kind = 'observation' AND s.review_status = 'approved'
      AND s.coordinate_contract = 2
    ORDER BY coalesce(s.observation_date, '') DESC, s.id DESC, i.is_primary DESC, i.sort_order, i.id`)
    .iterate(flowerId);
}

function getObservationCover(db, flowerId) {
  for (const row of observationCover(db, flowerId)) {
    if (canReadMedia(row.image_url)) {
      return { id: row.id, imageUrl: row.image_url, thumbnailUrl: row.thumbnail_url || row.card_url || row.image_url,
        markerUrl: row.marker_url, cardUrl: row.card_url };
    }
  }
  return null;
}

function listPublicObservations(flowerId, { cursor, limit }) {
  const db = getDb();
  const flower = db.prepare("SELECT id FROM flowers WHERE id=? AND coalesce(deleted_at,'')='' AND coalesce(removed_at,'')=''").get(flowerId);
  if (!flower) throw Object.assign(new Error("Flower not found"), { status: 404, code: "NOT_FOUND" });
  const invalid = () => Object.assign(new Error("Invalid pagination"), { status: 400, code: "INVALID_INPUT" });
  const size = limit === undefined ? 20 : Number(limit);
  if (!Number.isSafeInteger(size) || size < 1 || size > 50) throw invalid();
  let after = null;
  if (cursor) {
    try { after = JSON.parse(Buffer.from(cursor, "base64url").toString()); }
    catch { throw invalid(); }
    if (!Array.isArray(after) || after.length !== 2 || typeof after[0] !== "string" || !Number.isSafeInteger(after[1])) throw invalid();
  }
  const rows = db.prepare(`SELECT *, coalesce(observation_date, '') AS sort_date FROM submissions
    WHERE approved_flower_id = ? AND kind='observation' AND review_status='approved'
      AND coordinate_contract = 2
      AND (? = 0 OR (coalesce(observation_date, ''), id) < (?, ?))
    ORDER BY sort_date DESC, id DESC LIMIT ?`).all(flowerId, Number(Boolean(after)), after?.[0] ?? "", after?.[1] ?? 0, size + 1);
  const page = rows.slice(0, size);
  const last = page.at(-1);
  return {
    items: page.map(row => ({
      id: row.id, observationDate: row.observation_date, name: row.name, flowerType: row.type || null,
      bloomStatus: row.status, note: row.note, images: observationImages(db, row.id)
    })),
    nextCursor: rows.length > size ? Buffer.from(JSON.stringify([last.sort_date, last.id])).toString("base64url") : null
  };
}

function listFeaturedVantagePoints(flowerId) {
  const db = getDb();
  const rows = db.prepare(`SELECT s.id, s.lng, s.lat FROM submissions s
    JOIN flowers f ON f.id = s.approved_flower_id
    WHERE f.id=? AND coalesce(f.deleted_at,'')='' AND coalesce(f.removed_at,'')=''
      AND s.kind='observation' AND s.review_status='approved' AND s.is_featured=1
      AND s.coordinate_contract=2 AND s.lng IS NOT NULL AND s.lat IS NOT NULL
      AND s.location_source IN ('exif','geolocation','manual-map','manual-adjust')
    ORDER BY s.observation_date DESC, s.id DESC LIMIT 5`).all(flowerId);
  return rows.flatMap(row => {
    const [image] = observationImages(db, row.id);
    return image ? [{ observationId: row.id, lng: row.lng, lat: row.lat, image }] : [];
  });
}

module.exports = { getObservationCover, listFeaturedVantagePoints, listPublicObservations };
