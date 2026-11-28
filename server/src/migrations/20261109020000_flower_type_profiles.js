module.exports = {
  description: 'Add profile and featured settings to the flower type dictionary',
  up(db) {
    db.exec(`
      ALTER TABLE flower_types ADD COLUMN profile_json TEXT DEFAULT '{}';
      ALTER TABLE flower_types ADD COLUMN is_featured INTEGER DEFAULT 0;
    `);
  }
};
