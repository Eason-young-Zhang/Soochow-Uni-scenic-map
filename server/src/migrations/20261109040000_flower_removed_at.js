module.exports = {
  description: 'Add flower visibility, edit version and manual cover fields',
  up(db) {
    db.exec(`
      ALTER TABLE flowers ADD COLUMN removed_at TEXT DEFAULT '';
      ALTER TABLE flowers ADD COLUMN version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE flowers ADD COLUMN cover_image_id INTEGER;
      CREATE TABLE blocked_media_assets (
        asset_url TEXT PRIMARY KEY,
        blocked_at TEXT NOT NULL
      );
    `);
  }
};
