const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { ensureSchema } = require('./schemaService');
const { resolveMigrationsDir, verifyMigrations, runPendingMigrations } = require('./migrationService');
const rootDir = path.resolve(__dirname, '../..');
const defaultMigrationsDir = resolveMigrationsDir(rootDir);
const initSql = fs.readFileSync(path.join(rootDir, 'src/sql/init.sql'), 'utf8');

function assertHistory(db, migrationsDir) {
  const state = verifyMigrations(db, { migrationsDir });
  if (!state.ok) throw new Error(`Migration history mismatch: ${[...state.checksumMismatch, ...state.appliedButMissing].join(', ')}`);
  return state;
}

function assertIntegrity(db) {
  if (db.pragma('quick_check', { simple: true }) !== 'ok') throw new Error('SQLite quick_check failed');
  if (db.pragma('foreign_key_check').length) throw new Error('Foreign key violations; inspect data before upgrading');
}

function assertDatabaseReady(db, { migrationsDir = defaultMigrationsDir } = {}) {
  const state = assertHistory(db, migrationsDir);
  if (state.pending.length) throw new Error('Database upgrade required: back up, run db:migrate:dry-run, then db:migrate before starting');
  // Compare against the base schema in memory. Checking a database never creates tables in it.
  const expected = new Database(':memory:');
  try {
    expected.exec(initSql);
    for (const { name } of expected.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) {
      const actual = new Set(db.prepare(`PRAGMA table_info(${name})`).all().map(column => column.name));
      for (const column of expected.prepare(`PRAGMA table_info(${name})`).all()) {
        if (!actual.has(column.name)) throw new Error(`Missing schema: ${name}.${column.name}; run explicit database upgrade`);
      }
    }
    if (!db.prepare('PRAGMA table_info(submissions)').all().some(c => c.name === 'publication_removed_at')) {
      throw new Error('Missing schema: submissions.publication_removed_at');
    }
    for (const { name } of expected.prepare("SELECT name FROM sqlite_master WHERE type='index' AND sql IS NOT NULL").all()) {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?").get(name)) throw new Error(`Missing index: ${name}`);
    }
  } finally { expected.close(); }
  assertIntegrity(db);
  return state;
}

function upgradeDatabase(db, { migrationsDir = defaultMigrationsDir, seedDemo = false, logger = console } = {}) {
  // All compatibility DDL, data backfills and migration records commit together.
  return db.transaction(() => {
    assertHistory(db, migrationsDir);
    assertIntegrity(db);
    const pristine = !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get();
    if (seedDemo && !pristine) throw new Error('--seed-demo is only allowed on a new empty database');
    ensureSchema(db);
    db.exec(initSql);
    ensureSchema(db);
    if (seedDemo) db.exec(fs.readFileSync(path.join(rootDir, 'src/sql/seed.sql'), 'utf8'));
    const result = runPendingMigrations(db, { migrationsDir, logger });
    assertDatabaseReady(db, { migrationsDir });
    return { ...result, seededDemo: seedDemo };
  }).immediate();
}

module.exports = { upgradeDatabase, assertDatabaseReady };
