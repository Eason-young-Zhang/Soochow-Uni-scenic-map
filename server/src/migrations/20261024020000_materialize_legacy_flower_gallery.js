module.exports = {
  description: 'Materialize legacy covers once so flower reads no longer write gallery rows',
  up(db) {
    // Preserve the original URL; no guessed derivatives, filesystem writes or link repairs.
    db.exec(`INSERT INTO flower_images
      (flower_id, image_url, thumbnail_url, marker_url, card_url, is_thumbnail, sort_order, created_at)
      SELECT f.id, f.image_url, f.image_url, f.image_url, f.image_url, 1, 0, f.created_at
      FROM flowers f WHERE COALESCE(f.image_url, '') != ''
      AND NOT EXISTS (SELECT 1 FROM flower_images i WHERE i.flower_id = f.id)`);
  }
};
