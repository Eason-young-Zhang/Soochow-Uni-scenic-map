#!/usr/bin/env node
// 审计基准：测量 v2 后台队列在 100/1000 条数据下的查询次数与耗时。
// 仅使用临时内存库；输出 JSON，便于回归比较。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'suda-bench-'));
process.env.DB_PATH = ':memory:';
process.env.UPLOAD_DIR = path.join(tmpDir, 'uploads');
process.env.ADMIN_LOG_PATH = path.join(tmpDir, 'admin.log');
process.env.NODE_ENV = 'test';
process.env.ADMIN_AUTH_BYPASS = '1';
process.env.HOST = '127.0.0.1';

const dbModule = require('../server/src/db');
dbModule.initDb({ seedDemo: false });
const db = dbModule.getDb();
const review = require('../server/src/services/submissionV2ReviewService');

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

function seed(count) {
  const now = new Date().toISOString();
  return db.transaction(() => {
    for (let index = 0; index < count; index += 1) {
      const result = insertSubmission.run(
        `基准花点 ${index}`, 'sakura', '[3]', 121.5 + index * 1e-5, 31.3, now,
        'observation', 2, 'pending', 121.51, 31.31, 'public', '[]', '2026-11-01', 'user', 0
      );
      insertImage.run(result.lastInsertRowid, `/uploads/bench-${index}.jpg`, 1, 0, now);
    }
  })();
}

function measure(rows) {
  let queries = 0;
  const originalPrepare = db.prepare.bind(db);
  db.prepare = (sql) => { queries += 1; return originalPrepare(sql); };
  try {
    const startedAt = process.hrtime.bigint();
    const page = review.listSubmissions({ limit: 50 });
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    return { rows, items: page.items.length, queries, durationMs: Math.round(durationMs * 100) / 100, hasMore: Boolean(page.nextCursor) };
  } finally {
    db.prepare = originalPrepare;
  }
}

seed(100);
const hundred = measure(100);
seed(900);
const thousand = measure(1000);
console.log(JSON.stringify({ queue: [hundred, thousand] }, null, 2));
fs.rmSync(tmpDir, { recursive: true, force: true });
