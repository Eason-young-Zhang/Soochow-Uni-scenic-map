const test = require("node:test");
const assert = require("node:assert/strict");

const { mapSubmission, mapSubmissionLite } = require("../src/skills/submission/mapperSkill");

test("mapSubmission converts database row into stable API shape", () => {
  const row = {
    id: 7,
    name: "晚樱",
    type: "sakura",
    custom_type: "",
    status: "盛开",
    period: "3 月 · 盛开",
    location_text: "光华楼前",
    note: "适合晨拍",
    lng: 120.6418,
    lat: 31.2991,
    months_json: "[3,4]",
    flower_tags_json: JSON.stringify(["樱花", "校园热门"]),
    image_url: "/uploads/example-processed.jpg",
    image_original_name: "example.jpg",
    location_source: "exif",
    review_status: "pending",
    approved_flower_id: null,
    deleted_at: "",
    created_at: "2026-04-26T00:00:00.000Z",
    reviewed_at: ""
  };

  const mapped = mapSubmission(row);
  assert.equal(mapped.coverImageUrl, "/uploads/example-processed.jpg");
  assert.equal(mapped.cardUrl, "/uploads/example-card256.jpg");
  assert.deepEqual(mapped.months, [3, 4]);
  assert.deepEqual(mapped.flowerTags, ["樱花", "校园热门"]);
  assert.equal(mapped.locationSource, "exif");
});

test("mapSubmissionLite keeps admin-lite payload minimal and consistent", () => {
  const lite = mapSubmissionLite({
    id: 8,
    name: "白玉兰",
    type: "magnolia",
    custom_type: "",
    status: "初放",
    period: "3 月 · 初放",
    location_text: "教学楼东侧",
    note: "",
    lng: 121.5,
    lat: 31.2,
    months_json: "[3]",
    flower_tags_json: JSON.stringify(["玉兰"]),
    image_url: "/uploads/magnolia-processed.jpg",
    image_original_name: "magnolia.jpg",
    location_source: "manual-map",
    review_status: "approved",
    approved_flower_id: 99,
    deleted_at: "",
    created_at: "2026-04-26T00:00:00.000Z",
    reviewed_at: "2026-04-26T01:00:00.000Z"
  });

  assert.deepEqual(Object.keys(lite).sort(), [
    "approvedFlowerId",
    "cardUrl",
    "createdAt",
    "customType",
    "deletedAt",
    "flowerTags",
    "id",
    "imageUrl",
    "lat",
    "lng",
    "locationSource",
    "locationText",
    "months",
    "name",
    "note",
    "period",
    "reviewStatus",
    "reviewedAt",
    "status",
    "type"
  ]);
  assert.equal(lite.cardUrl, "/uploads/magnolia-card256.jpg");
});
