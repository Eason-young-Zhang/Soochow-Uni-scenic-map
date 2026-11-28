function rebuildWithNullableCoordinates(db) {
  const columns = db.pragma('table_info(submissions)');
  if (!columns.some(({ name, notnull }) => ['lng', 'lat'].includes(name) && notnull)) return;

  const tables = ['submissions', 'submission_images'];
  const definitions = tables.map(name => ({
    name,
    sql: db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").pluck().get(name),
    indexes: db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL").pluck().all(name),
    sequence: db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').pluck().get(name)
  }));

  // Renaming the parent moves the old child's foreign key to the old parent.
  // Rebuild both before removing the old copies, so image links never cascade away.
  for (const { name } of definitions) db.exec(`ALTER TABLE ${name} RENAME TO ${name}_before_v2`);
  for (const { name, sql, sequence } of definitions) {
    db.exec(sql.replace(/\b(lng|lat)\s+REAL\s+NOT\s+NULL\b/gi, '$1 REAL'));
    db.exec(`INSERT INTO ${name} SELECT * FROM ${name}_before_v2`);
    if (sequence !== undefined) {
      db.prepare('DELETE FROM sqlite_sequence WHERE name = ?').run(name);
      db.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run(name, sequence);
    }
  }
  db.exec('DROP TABLE submission_images_before_v2; DROP TABLE submissions_before_v2');
  for (const { indexes } of definitions) {
    for (const sql of indexes) db.exec(sql);
  }
}

module.exports = {
  description: 'Add submission ownership, observation metadata and many-to-one flower links',
  up(db) {
    db.exec('DROP INDEX IF EXISTS idx_submissions_approved_flower_id_unique');
    rebuildWithNullableCoordinates(db);
    db.exec(`
      ALTER TABLE submissions ADD COLUMN kind TEXT NOT NULL DEFAULT 'observation'
        CHECK (kind IN ('observation', 'correction', 'removal'));
      ALTER TABLE submissions ADD COLUMN client_request_id TEXT;
      ALTER TABLE submissions ADD COLUMN request_fingerprint TEXT;
      ALTER TABLE submissions ADD COLUMN version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE submissions ADD COLUMN updated_at TEXT;
      ALTER TABLE submissions ADD COLUMN observation_date TEXT;
      ALTER TABLE submissions ADD COLUMN observation_date_source TEXT;
      ALTER TABLE submissions ADD COLUMN meta_flags_json TEXT DEFAULT '[]';
      ALTER TABLE submissions ADD COLUMN subject_lng REAL;
      ALTER TABLE submissions ADD COLUMN subject_lat REAL;
      ALTER TABLE submissions ADD COLUMN target_flower_id INTEGER;
      ALTER TABLE submissions ADD COLUMN target_submission_id INTEGER;
      ALTER TABLE submissions ADD COLUMN deleted_by TEXT DEFAULT '';
      ALTER TABLE submissions ADD COLUMN receipt_token_hash TEXT;
      ALTER TABLE submissions ADD COLUMN consent_at TEXT;
      ALTER TABLE submissions ADD COLUMN consent_version TEXT;
      ALTER TABLE submissions ADD COLUMN proposed_changes_json TEXT;
      ALTER TABLE submissions ADD COLUMN source TEXT;
      ALTER TABLE submissions ADD COLUMN coordinate_contract INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE submissions ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1));
      UPDATE submissions
      SET observation_date = substr(created_at, 1, 10), observation_date_source = 'submitted'
      WHERE date(substr(created_at, 1, 10)) = substr(created_at, 1, 10);
      CREATE UNIQUE INDEX idx_submissions_client_request_id ON submissions(client_request_id);
      CREATE UNIQUE INDEX idx_submissions_receipt_token_hash ON submissions(receipt_token_hash);
      CREATE INDEX IF NOT EXISTS idx_submissions_approved_flower_id
        ON submissions(approved_flower_id) WHERE approved_flower_id IS NOT NULL;
    `);
  }
};
