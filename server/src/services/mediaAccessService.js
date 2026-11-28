const { getDb } = require('../db');

// Derived images share the processed image's visibility, including legacy DBs
// where only the processed URL is stored. No arbitrary directory is public.
function canonicalMediaUrl(url) {
  return url.replace(/-(?:thumb|marker64|card256)\.jpg$/i, '-processed.jpg');
}

function isMediaBlocked(url, db = getDb()) {
  return typeof url === 'string' && url.length > 0
    && Boolean(db.prepare('SELECT 1 FROM blocked_media_assets WHERE asset_url = ?').get(canonicalMediaUrl(url)));
}

function canReadMedia(url, admin = false) {
  const processed = canonicalMediaUrl(url);
  const db = getDb();
  if (!admin && isMediaBlocked(url, db)) return false;
  const visible = admin ? '1=1' : "COALESCE(f.deleted_at, '') = '' AND COALESCE(f.removed_at, '') = ''";
  const flower = db.prepare(`SELECT 1 FROM flowers f WHERE ${visible} AND (
    f.image_url IN (?, ?) OR EXISTS (
      SELECT 1 FROM flower_images i WHERE i.flower_id = f.id AND
      (i.image_url IN (?, ?) OR i.thumbnail_url = ? OR i.marker_url = ? OR i.card_url = ?)
    )) LIMIT 1`).get(url, processed, url, processed, url, url, url);
  if (flower) return true;
  if (!admin) return Boolean(db.prepare(`SELECT 1 FROM submission_images i
    JOIN submissions s ON s.id = i.submission_id
    JOIN flowers f ON f.id = s.approved_flower_id
    WHERE s.coordinate_contract = 2 AND s.kind = 'observation' AND s.review_status = 'approved'
      AND ${visible}
      AND (i.image_url IN (?, ?) OR i.thumbnail_url = ? OR i.marker_url = ? OR i.card_url = ?)
    LIMIT 1`).get(url, processed, url, url, url));
  return Boolean(db.prepare('SELECT 1 FROM submissions WHERE image_url IN (?, ?) UNION ALL SELECT 1 FROM submission_images WHERE image_url IN (?, ?) OR thumbnail_url = ? OR marker_url = ? OR card_url = ? LIMIT 1').get(url, processed, url, processed, url, url, url));
}
module.exports = { canReadMedia, canonicalMediaUrl, isMediaBlocked };
