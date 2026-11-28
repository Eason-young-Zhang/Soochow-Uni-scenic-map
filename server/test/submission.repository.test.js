const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");

const {
  getSubmissionRowById,
  insertSubmissionRow,
  listSubmissionRows,
  updateSubmissionApprovedFlower,
  updateSubmissionReviewRow,
  updateSubmissionRow
} = require("../src/skills/submission/repositorySkill");

function createTestDb() {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      custom_type TEXT,
      status TEXT,
      period TEXT,
      location_text TEXT,
      note TEXT,
      lng REAL NOT NULL,
      lat REAL NOT NULL,
      months_json TEXT NOT NULL,
      image_url TEXT,
      image_original_name TEXT,
      flower_tags_json TEXT DEFAULT '[]',
      location_source TEXT,
      review_status TEXT NOT NULL DEFAULT 'pending',
      approved_flower_id INTEGER,
      deleted_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );
  `);
  return db;
}

function buildSubmissionValues(overrides = {}) {
  return {
    name: "晚樱",
    type: "sakura",
    custom_type: "",
    status: "盛开",
    period: "3 月 · 盛开",
    location_text: "光华楼前",
    note: "测试数据",
    lng: 120.6418,
    lat: 31.2991,
    months_json: "[3]",
    flower_tags_json: JSON.stringify(["樱花"]),
    image_url: "/uploads/example-processed.jpg",
    image_original_name: "example.jpg",
    location_source: "exif",
    review_status: "pending",
    approved_flower_id: null,
    created_at: "2026-04-26T00:00:00.000Z",
    reviewed_at: "",
    ...overrides
  };
}

test("repository skill inserts, lists, updates and retrieves submission rows", () => {
  const db = createTestDb();
  const inserted = insertSubmissionRow(db, buildSubmissionValues());

  assert.equal(inserted.id, 1);
  assert.equal(inserted.name, "晚樱");
  assert.equal(getSubmissionRowById(db, inserted.id).type, "sakura");

  updateSubmissionRow(db, inserted.id, {
    name: "重瓣樱花",
    type: "sakura",
    custom_type: "",
    status: "初放",
    period: "4 月 · 初放",
    location_text: "相辉堂前",
    note: "更新后",
    lng: 121.6,
    lat: 31.3,
    months_json: "[4]",
    flower_tags_json: JSON.stringify(["樱花", "校园热门"]),
    deleted_at: "",
    location_source: "manual-map"
  });

  updateSubmissionReviewRow(db, inserted.id, {
    reviewStatus: "approved",
    reviewedAt: "2026-04-26T01:00:00.000Z",
    deletedAt: ""
  });
  updateSubmissionApprovedFlower(db, inserted.id, 88);

  const listed = listSubmissionRows(db, { reviewStatus: "approved" });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].name, "重瓣樱花");
  assert.equal(listed[0].approved_flower_id, 88);
  assert.equal(listed[0].review_status, "approved");
});
