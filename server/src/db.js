const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const config = require("./config");
const { upgradeDatabase, assertDatabaseReady } = require("./services/databaseUpgradeService");
let db;

function openDb(create = false) {
  if (!db) {
    if (create && config.dbPath !== ":memory:") fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
    db = new Database(config.dbPath, { fileMustExist: !create && config.dbPath !== ":memory:" });
    db.pragma("foreign_keys = ON");
    db.pragma("busy_timeout = 5000");
    // WAL 能改善并发读写，但会把已存在库改为 WAL 模式（文件头/伴随文件变化），
    // 与“只读命令零副作用”的既有保证冲突；因此改为显式开关。
    if (config.dbPath !== ":memory:" && String(process.env.SQLITE_WAL || "").trim() === "1") {
      db.pragma("journal_mode = WAL");
    }
  }
  return db;
}

// Opening/reading must never migrate, seed, repair links or generate media.
function getDb() { return openDb(); }
function initDb(options = {}) { return upgradeDatabase(openDb(true), options); }
function checkDb() { return assertDatabaseReady(getDb()); }

if (require.main === module) {
  try {
    if (!process.argv.includes("--init")) throw new Error("Use --init [--seed-demo]");
    initDb({ seedDemo: process.argv.includes("--seed-demo") });
    console.log(`Database initialized at ${config.dbPath}`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { if (db) db.close(); }
}
module.exports = { getDb, initDb, checkDb };
