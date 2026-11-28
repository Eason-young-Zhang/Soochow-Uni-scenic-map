module.exports = {
  description: "baseline marker for migration framework adoption",
  up() {
    // No-op baseline.
    // Existing schema compatibility is still guarded by init.sql + ensureSchema().
    // Future changes should be appended as new migration files.
  }
};
