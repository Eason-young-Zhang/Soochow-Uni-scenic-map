const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');
const config = require('../config');
const { resolveMigrationsDir, collectMigrationState, verifyMigrations } = require('../services/migrationService');
const { upgradeDatabase, assertDatabaseReady } = require('../services/databaseUpgradeService');

async function main() {
  const command = process.argv[2] || 'status';
  if (!['status', 'verify', 'up', 'dry-run'].includes(command) || process.argv.length > 3) {
    throw new Error('Usage: migrate.js status|verify|dry-run|up; use db:init for a new database');
  }
  if (config.dbPath === ':memory:') throw new Error('Migration CLI requires an existing disk database');
  const migrationsDir = resolveMigrationsDir(config.rootDir);
  const db = new Database(config.dbPath, { readonly: command !== 'up', fileMustExist: true });
  let scratch;
  let candidate;
  try {
    db.pragma('foreign_keys = ON');
    if (command !== 'up') db.pragma('query_only = ON');
    if (command === 'status') {
      const state = collectMigrationState(db, { migrationsDir });
      console.log(JSON.stringify(state, null, 2));
    } else if (command === 'verify') {
      const state = verifyMigrations(db, { migrationsDir });
      let readinessError = null;
      try { assertDatabaseReady(db); } catch (error) { readinessError = error.message; }
      console.log(JSON.stringify({ ...state, ready: !readinessError, readinessError }, null, 2));
      if (readinessError) process.exitCode = 1;
    } else if (command === 'dry-run') {
      scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'suda-migration-'));
      const copyPath = path.join(scratch, 'candidate.db');
      await db.backup(copyPath);
      candidate = new Database(copyPath);
      candidate.pragma('foreign_keys = ON');
      console.log(JSON.stringify({ mode: 'isolated-copy', ...upgradeDatabase(candidate) }, null, 2));
    } else {
      console.log(JSON.stringify({ mode: 'upgrade', ...upgradeDatabase(db) }, null, 2));
    }
  } finally {
    if (candidate) candidate.close();
    db.close();
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(`[db:migrate] ${error.message}`); process.exitCode = 1; });
