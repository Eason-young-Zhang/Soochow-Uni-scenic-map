module.exports = {
  description: "add submission image gallery table",
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS submission_images (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        submission_id INTEGER NOT NULL,
        image_url TEXT NOT NULL,
        thumbnail_url TEXT,
        marker_url TEXT,
        card_url TEXT,
        is_primary INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        original_name TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_submission_images_submission_id ON submission_images(submission_id);
      CREATE INDEX IF NOT EXISTS idx_submission_images_primary ON submission_images(submission_id, is_primary DESC, sort_order ASC, id ASC);
    `);
  }
};
