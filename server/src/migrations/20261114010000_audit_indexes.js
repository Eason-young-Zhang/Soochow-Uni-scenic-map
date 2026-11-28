module.exports = {
  description: 'Add queue, visibility and contract indexes from project audit',
  up(db) {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_submissions_queue ON submissions(review_status, kind, created_at, id);
      CREATE INDEX IF NOT EXISTS idx_submissions_queue_time ON submissions(review_status, created_at, id);
      CREATE INDEX IF NOT EXISTS idx_submissions_contract ON submissions(coordinate_contract);
      CREATE INDEX IF NOT EXISTS idx_flowers_visibility ON flowers(deleted_at, removed_at);
      CREATE INDEX IF NOT EXISTS idx_flowers_source_kind ON flowers(source_kind);
    `);
  }
};
