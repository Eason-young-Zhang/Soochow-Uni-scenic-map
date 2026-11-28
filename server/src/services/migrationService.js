const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const MIGRATION_NAME_REGEX = /^\d{14}_[a-z0-9_]+\.(js|sql)$/;

function resolveMigrationsDir(rootDir) {
  return path.resolve(rootDir, "src", "migrations");
}

function sha256(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function tableExists(db, tableName) {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName);
  return Boolean(row);
}

function columnExists(db, tableName, columnName) {
  if (!tableExists(db, tableName)) {
    return false;
  }
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
  return columns.some((column) => column.name === columnName);
}

function indexExists(db, indexName) {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?")
    .get(indexName);
  return Boolean(row);
}

function ensureMigrationsTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      version TEXT NOT NULL UNIQUE,
      checksum TEXT NOT NULL,
      kind TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      applied_at TEXT NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0
    )
  `);
}

function listMigrationDescriptors(migrationsDir) {
  if (!fs.existsSync(migrationsDir)) {
    return [];
  }

  const entries = fs.readdirSync(migrationsDir, { withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  const invalid = files.filter((fileName) => !MIGRATION_NAME_REGEX.test(fileName));

  if (invalid.length > 0) {
    throw new Error(
      `Invalid migration file name(s): ${invalid.join(", ")}. Expected pattern: YYYYMMDDHHMMSS_name.(js|sql)`
    );
  }

  return files
    .sort((a, b) => a.localeCompare(b))
    .map((fileName) => {
      const fullPath = path.resolve(migrationsDir, fileName);
      const content = fs.readFileSync(fullPath);
      const ext = path.extname(fileName).toLowerCase();
      return {
        version: fileName,
        fullPath,
        checksum: sha256(content),
        kind: ext === ".sql" ? "sql" : "js"
      };
    });
}

function loadAppliedMigrations(db) {
  if (!tableExists(db, "schema_migrations")) return { rows: [], byVersion: new Map() };
  const rows = db
    .prepare("SELECT version, checksum, kind, description, applied_at, duration_ms FROM schema_migrations ORDER BY version ASC")
    .all();
  const byVersion = new Map();
  rows.forEach((row) => {
    byVersion.set(row.version, row);
  });
  return { rows, byVersion };
}

function createHelpers(db) {
  return {
    tableExists: (tableName) => tableExists(db, tableName),
    columnExists: (tableName, columnName) => columnExists(db, tableName, columnName),
    indexExists: (indexName) => indexExists(db, indexName),
    addColumnIfMissing(tableName, columnName, columnSql) {
      if (!tableExists(db, tableName)) return false;
      if (columnExists(db, tableName, columnName)) return false;
      db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnSql}`);
      return true;
    },
    createIndexIfMissing(indexName, createIndexSql) {
      if (indexExists(db, indexName)) return false;
      db.exec(createIndexSql);
      return true;
    }
  };
}

function applySingleMigration(db, descriptor, logger) {
  const startAt = Date.now();
  let description = "";
  return db.transaction(() => {
    if (descriptor.kind === "sql") {
      const sql = fs.readFileSync(descriptor.fullPath, "utf8");
      db.exec(sql);
    } else {
      delete require.cache[require.resolve(descriptor.fullPath)];
      const migrationModule = require(descriptor.fullPath);
      if (!migrationModule || typeof migrationModule.up !== "function") {
        throw new Error(`JS migration ${descriptor.version} must export an up(db, helpers) function`);
      }
      description = String(migrationModule.description || "").trim();
      const result = migrationModule.up(db, createHelpers(db));
      if (result && typeof result.then === "function") throw new Error("Migrations must be synchronous");
    }

    const durationMs = Date.now() - startAt;
    db.prepare(
      "INSERT INTO schema_migrations (version, checksum, kind, description, applied_at, duration_ms) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(
      descriptor.version,
      descriptor.checksum,
      descriptor.kind,
      description,
      new Date().toISOString(),
      durationMs
    );
    return { version: descriptor.version, durationMs };
  })();
}

function collectMigrationState(db, options = {}) {
  const migrationsDir = options.migrationsDir;
  const descriptors = listMigrationDescriptors(migrationsDir);
  const { rows: appliedRows, byVersion } = loadAppliedMigrations(db);

  const states = descriptors.map((descriptor) => {
    const applied = byVersion.get(descriptor.version);
    if (!applied) {
      return { ...descriptor, applied: false, checksumMatch: true };
    }
    return {
      ...descriptor,
      applied: true,
      checksumMatch: applied.checksum === descriptor.checksum,
      appliedAt: applied.applied_at,
      durationMs: applied.duration_ms
    };
  });

  const appliedButMissing = appliedRows
    .filter((row) => !descriptors.some((descriptor) => descriptor.version === row.version))
    .map((row) => row.version);

  return {
    states,
    appliedButMissing
  };
}

function verifyMigrations(db, options = {}) {
  const state = collectMigrationState(db, options);
  const checksumMismatch = state.states.filter((item) => item.applied && !item.checksumMatch);
  const ok = checksumMismatch.length === 0 && state.appliedButMissing.length === 0;
  return {
    ok,
    checksumMismatch: checksumMismatch.map((item) => item.version),
    appliedButMissing: state.appliedButMissing,
    pending: state.states.filter((item) => !item.applied).map((item) => item.version),
    applied: state.states.filter((item) => item.applied).map((item) => item.version)
  };
}

function runPendingMigrations(db, options = {}) {
  const logger = options.logger || console;
  const migrationsDir = options.migrationsDir;
  const state = collectMigrationState(db, { migrationsDir });

  const checksumMismatch = state.states.filter((item) => item.applied && !item.checksumMatch);
  if (checksumMismatch.length > 0) {
    throw new Error(`Checksum mismatch for applied migration(s): ${checksumMismatch.map((item) => item.version).join(", ")}`);
  }
  if (state.appliedButMissing.length > 0) {
    throw new Error(`Applied migration file(s) missing locally: ${state.appliedButMissing.join(", ")}`);
  }

  const pending = state.states.filter((item) => !item.applied);
  const applied = db.transaction(() => {
    ensureMigrationsTable(db);
    return pending.map(descriptor => applySingleMigration(db, descriptor, logger));
  }).immediate();

  return {
    appliedCount: applied.length,
    applied,
    pendingAfterRun: 0
  };
}

module.exports = {
  resolveMigrationsDir,
  collectMigrationState,
  verifyMigrations,
  runPendingMigrations
};
