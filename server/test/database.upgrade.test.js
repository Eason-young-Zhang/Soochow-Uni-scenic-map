const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const Database = require('better-sqlite3');
const { upgradeDatabase, assertDatabaseReady } = require('../src/services/databaseUpgradeService');
const { collectMigrationState } = require('../src/services/migrationService');
const migrationsDir = path.resolve(__dirname, '../src/migrations');
const initSql = fs.readFileSync(path.resolve(__dirname, '../src/sql/init.sql'), 'utf8');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function legacy(db) {
  db.exec(initSql);
  db.exec(`DROP TABLE submission_images;
    DROP INDEX idx_flowers_submission_id_unique;
    ALTER TABLE flowers DROP COLUMN submission_id;
    ALTER TABLE flowers DROP COLUMN dominant_color;
    INSERT INTO flowers(name,type,lng,lat,months_json,image_url,source_kind,deleted_at,created_at,updated_at)
    VALUES('edited seed','sakura',121,31,'[2,3]','/TestPic/custom.jpg','seed','kept-deleted','created','edited');
    INSERT INTO campus_fences(campus_key,campus_name,polygon_json,is_active,updated_at)
    VALUES('handan','custom fence','[[1,2],[3,4],[5,6]]',0,'edited');`);
}
function snapshot(db) {
  const schema = db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY name').all();
  const data = schema.filter(s => s.type === 'table').map(s => ({ name: s.name, rows: db.prepare(`SELECT * FROM "${s.name}" ORDER BY rowid`).all() }));
  return { schema, data };
}

test('legacy upgrade is atomic, preserves edited/deleted seed and fences, and never reseeds', () => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  try {
    legacy(db);
    const fence = db.prepare('SELECT * FROM campus_fences').all();
    const flower = db.prepare('SELECT * FROM flowers').get();
    assert.throws(() => assertDatabaseReady(db), /upgrade required/);
    upgradeDatabase(db);
    assertDatabaseReady(db);
    const after = db.prepare('SELECT * FROM flowers').get();
    for (const [key, value] of Object.entries(flower)) assert.equal(after[key], value, key);
    assert.deepEqual(db.prepare('SELECT * FROM campus_fences').all(), fence);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM flower_types').get().n, 0);
    assert.equal(db.prepare('SELECT image_url FROM flower_images').get().image_url, flower.image_url);
    db.exec('DELETE FROM flowers');
    upgradeDatabase(db);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM flowers').get().n, 0);
    assert.throws(() => upgradeDatabase(db, { seedDemo: true }), /only allowed/);
  } finally { db.close(); }
});

test('late migration failure rolls back compatibility, earlier migrations and ledger together', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suda-migration-failure-'));
  const db = new Database(':memory:');
  try {
    legacy(db);
    fs.cpSync(migrationsDir, dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '20990101000000_injected_failure.js'), `exports.up=db=>{db.exec("UPDATE flowers SET name='wrong'");throw new Error('injected migration failure')}`);
    const before = snapshot(db);
    assert.throws(() => upgradeDatabase(db, { migrationsDir: dir }), /injected migration failure/);
    assert.deepEqual(snapshot(db), before);
    assert.equal(db.inTransaction, false);
    fs.unlinkSync(path.join(dir, '20990101000000_injected_failure.js'));
    upgradeDatabase(db, { migrationsDir: dir });
    const upgraded = snapshot(db);
    fs.appendFileSync(path.join(dir, fs.readdirSync(dir)[0]), '\n// changed historical checksum');
    assert.throws(() => upgradeDatabase(db, { migrationsDir: dir }), /history mismatch/);
    assert.deepEqual(snapshot(db), upgraded);
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('duplicate legacy links fail without silent repair or partial DDL', () => {
  const db = new Database(':memory:');
  try {
    db.exec(initSql);
    db.exec(`DROP INDEX idx_flowers_submission_id_unique;
      INSERT INTO flowers(name,type,lng,lat,months_json,submission_id,created_at,updated_at)
      VALUES('one','other',1,1,'[]',9,'now','now'),('two','other',1,1,'[]',9,'now','now');`);
    const before = snapshot(db);
    assert.throws(() => upgradeDatabase(db), /UNIQUE constraint/);
    assert.deepEqual(snapshot(db), before);
  } finally { db.close(); }
});

test('status/verify/dry-run and rejected startup leave old disk database and media unchanged', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suda-upgrade-cli-'));
  const file = path.join(dir, 'old.db');
  const db = new Database(file);
  legacy(db); db.close();
  const env = { ...process.env, DB_PATH: file, UPLOAD_DIR: path.join(dir, 'uploads'), ADMIN_AUTH_BYPASS: '1', NODE_ENV: 'test', HOST: '127.0.0.1', AMAP_WEATHER_KEY: '' };
  const run = args => spawnSync(process.execPath, args, { cwd: path.resolve(__dirname, '..'), env, encoding: 'utf8', timeout: 15000 });
  try {
    const before = hash(file);
    for (const command of ['status', 'verify', 'dry-run']) {
      const result = run(['src/scripts/migrate.js', command]);
      assert.equal(result.status, command === 'verify' ? 1 : 0, result.stderr);
      assert.equal(hash(file), before);
    }
    const startup = run(['src/app.js']);
    assert.equal(startup.status, 1, startup.stderr);
    assert.match(startup.stderr, /upgrade required/);
    assert.equal(hash(file), before);
    assert.deepEqual(fs.readdirSync(dir), ['old.db']);
    const upgraded = run(['src/scripts/migrate.js', 'up']);
    assert.equal(upgraded.status, 0, upgraded.stderr);
    const readOnly = new Database(file, { readonly: true });
    assertDatabaseReady(readOnly); readOnly.close();
    // Missing-path status must never create a new database or parent directory.
    env.DB_PATH = path.join(dir, 'absent', 'typo.db');
    assert.equal(run(['src/scripts/migrate.js', 'status']).status, 1);
    assert.equal(fs.existsSync(path.dirname(env.DB_PATH)), false);
    const empty = new Database(':memory:');
    assert.equal(collectMigrationState(empty, { migrationsDir }).states.length, 9);
    assert.equal(empty.prepare("SELECT COUNT(*) n FROM sqlite_master").get().n, 0);
    empty.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('flower detail and list remain readable with SQLite query_only and unmaterialized legacy cover', async () => {
  process.env.DB_PATH = ':memory:';
  const { initDb, getDb, checkDb } = require('../src/db');
  initDb({ seedDemo: true });
  const db = getDb();
  try {
    const id = db.prepare('SELECT id FROM flowers LIMIT 1').get().id;
    db.prepare('DELETE FROM flower_images WHERE flower_id=?').run(id);
    db.prepare('UPDATE flowers SET image_url=? WHERE id=?').run('/uploads/legacy-cover.jpg', id);
    db.pragma('query_only = ON');
    checkDb();
    const service = require('../src/services/flowerService');
    assert.ok((await service.getFlowerById({id})).imageUrl);
    assert.ok((await service.listFlowers()).length);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM flower_images WHERE flower_id=?').get(id).n, 0);
  } finally { db.close(); }
});
