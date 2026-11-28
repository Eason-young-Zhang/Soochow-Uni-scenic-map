module.exports = {
  description: 'Retain a publication removal marker without deleting submission archives',
  up(db) {
    if (!db.prepare('PRAGMA table_info(submissions)').all().some(row => row.name === 'publication_removed_at')) {
      db.exec("ALTER TABLE submissions ADD COLUMN publication_removed_at TEXT NOT NULL DEFAULT ''");
    }
  }
};
