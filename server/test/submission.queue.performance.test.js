const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.DB_PATH = ":memory:";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "suda-queue-perf-"));
process.env.ADMIN_LOG_PATH = path.join(process.env.UPLOAD_DIR, "admin.log");
process.env.NODE_ENV = "test";
process.env.ADMIN_AUTH_BYPASS = "1";

const dbModule = require("../src/db");
const review = require("../src/services/submissionV2ReviewService");

test("v2 admin queue batches images instead of issuing per-row queries", () => {
  dbModule.initDb({ seedDemo: false });
  const db = dbModule.getDb();
  const now = new Date().toISOString();
  const insertSubmission = db.prepare(`
    INSERT INTO submissions
      (name,type,months_json,lng,lat,created_at,kind,coordinate_contract,review_status,
       subject_lng,subject_lat,source,meta_flags_json,observation_date,observation_date_source,version)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const insertImage = db.prepare(`
    INSERT INTO submission_images (submission_id,image_url,is_primary,sort_order,created_at)
    VALUES (?,?,?,?,?)
  `);
  db.transaction(() => {
    for (let index = 0; index < 50; index += 1) {
      const result = insertSubmission.run(
        `队列性能 ${index}`, "sakura", "[3]", 121.5, 31.3, now,
        "observation", 2, "pending", 121.51, 31.31, "public", "[]", "2026-11-01", "user", 0
      );
      insertImage.run(result.lastInsertRowid, `/uploads/perf-${index}.jpg`, 1, 0, now);
    }
  })();

  let queries = 0;
  const originalPrepare = db.prepare.bind(db);
  db.prepare = (sql) => { queries += 1; return originalPrepare(sql); };
  try {
    const page = review.listSubmissions({ limit: 50 });
    assert.equal(page.items.length, 50);
    assert.equal(page.items[0].images.length, 1);
    assert.ok(queries <= 10, `expected batched queries (<=10), got ${queries}`);
  } finally {
    db.prepare = originalPrepare;
  }
});
