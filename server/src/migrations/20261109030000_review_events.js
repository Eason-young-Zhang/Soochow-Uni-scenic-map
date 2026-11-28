module.exports = {
  description: 'Add structured audit events for submissions and flowers',
  up(db) {
    db.exec(`
      CREATE TABLE review_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        target_type TEXT NOT NULL CHECK (target_type IN ('submission', 'flower')),
        target_id INTEGER NOT NULL,
        action TEXT NOT NULL,
        from_status TEXT,
        to_status TEXT,
        actor TEXT,
        actor_type TEXT NOT NULL CHECK (actor_type IN ('admin', 'submitter', 'system')),
        reason_code TEXT,
        note TEXT,
        changes_json TEXT,
        ai_suggestion_json TEXT,
        version INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_review_events_target ON review_events(target_type, target_id, id);
      CREATE INDEX idx_review_events_actor ON review_events(actor, id);
    `);
  }
};
