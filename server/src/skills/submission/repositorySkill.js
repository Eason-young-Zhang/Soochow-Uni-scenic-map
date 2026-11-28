function listSubmissionRows(db, { reviewStatus }) {
  return reviewStatus
    ? db.prepare("SELECT * FROM submissions WHERE review_status = ? ORDER BY id DESC").all(reviewStatus)
    : db.prepare("SELECT * FROM submissions ORDER BY id DESC").all();
}

function getSubmissionRowById(db, id) {
  return db.prepare("SELECT * FROM submissions WHERE id = ?").get(id);
}

function listSubmissionImageRows(db, submissionId) {
  return db.prepare(`
    SELECT id, submission_id, image_url, thumbnail_url, marker_url, card_url, is_primary, sort_order, original_name, created_at
    FROM submission_images
    WHERE submission_id = ?
    ORDER BY is_primary DESC, sort_order ASC, id ASC
  `).all(submissionId);
}

function attachSubmissionImages(db, rows) {
  const items = Array.isArray(rows) ? rows : [];
  items.forEach((row) => {
    row.__images = listSubmissionImageRows(db, row.id);
  });
  return items;
}

function insertSubmissionRow(db, values) {
  const result = db.prepare(`
    INSERT INTO submissions (
      name, type, custom_type, status, period, location_text, note,
      lng, lat, months_json, flower_tags_json, image_url, image_original_name, location_source,
      review_status, approved_flower_id, created_at, reviewed_at
    ) VALUES (
      @name, @type, @custom_type, @status, @period, @location_text, @note,
      @lng, @lat, @months_json, @flower_tags_json, @image_url, @image_original_name, @location_source,
      @review_status, @approved_flower_id, @created_at, @reviewed_at
    )
  `).run(values);
  return getSubmissionRowById(db, result.lastInsertRowid);
}

function insertSubmissionImageRows(db, submissionId, images) {
  const rows = Array.isArray(images) ? images : [];
  if (!rows.length) return [];
  const insert = db.prepare(`
    INSERT INTO submission_images (
      submission_id, image_url, thumbnail_url, marker_url, card_url, is_primary, sort_order, original_name, created_at
    ) VALUES (
      @submission_id, @image_url, @thumbnail_url, @marker_url, @card_url, @is_primary, @sort_order, @original_name, @created_at
    )
  `);
  rows.forEach((image, index) => {
    if (!image || !image.imageUrl) return;
    insert.run({
      submission_id: submissionId,
      image_url: image.imageUrl,
      thumbnail_url: image.thumbnailUrl || "",
      marker_url: image.markerUrl || "",
      card_url: image.cardUrl || "",
      is_primary: index === 0 ? 1 : 0,
      sort_order: index,
      original_name: image.imageOriginalName || "",
      created_at: image.createdAt
    });
  });
  return listSubmissionImageRows(db, submissionId);
}

function insertSubmissionWithImages(db, values, images) {
  const tx = db.transaction(() => {
    const row = insertSubmissionRow(db, values);
    row.__images = insertSubmissionImageRows(db, row.id, images);
    return row;
  });
  return tx();
}

function updateSubmissionRow(db, id, values) {
  db.prepare(`
    UPDATE submissions
    SET
      name = @name,
      type = @type,
      custom_type = @custom_type,
      status = @status,
      period = @period,
      location_text = @location_text,
      note = @note,
      lng = @lng,
      lat = @lat,
      months_json = @months_json,
      flower_tags_json = @flower_tags_json,
      deleted_at = @deleted_at,
      location_source = @location_source
    WHERE id = @id
  `).run({
    id,
    ...values
  });

  return getSubmissionRowById(db, id);
}

function updateSubmissionReviewRow(db, id, { reviewStatus, reviewedAt, deletedAt }) {
  db.prepare("UPDATE submissions SET review_status = ?, reviewed_at = ?, deleted_at = ? WHERE id = ?")
    .run(reviewStatus, reviewedAt, deletedAt, id);
  return getSubmissionRowById(db, id);
}

function updateSubmissionApprovedFlower(db, id, flowerId) {
  db.prepare("UPDATE submissions SET approved_flower_id = ? WHERE id = ?").run(flowerId, id);
  return getSubmissionRowById(db, id);
}

module.exports = {
  attachSubmissionImages,
  getSubmissionRowById,
  insertSubmissionRow,
  insertSubmissionImageRows,
  insertSubmissionWithImages,
  listSubmissionImageRows,
  listSubmissionRows,
  updateSubmissionApprovedFlower,
  updateSubmissionReviewRow,
  updateSubmissionRow
};
