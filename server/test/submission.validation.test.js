const test = require("node:test");
const assert = require("node:assert/strict");

const {
  normalizeCreateSubmissionInput,
  normalizeReviewStatus,
  normalizeTagsJson,
  normalizeUpdateSubmissionInput
} = require("../src/skills/submission/validationSkill");

test("normalizeCreateSubmissionInput normalizes and trims submission fields", () => {
  const result = normalizeCreateSubmissionInput({
    name: "  晚樱  ",
    type: " sakura ",
    customType: "  ",
    status: " 盛开 ",
    month: "3",
    locationText: " 光华楼前 ",
    note: " 早上拍摄 ",
    lng: "120.6418",
    lat: "31.2991",
    flowerTags: JSON.stringify(["樱花", "樱花", "  校园热门 "]),
    locationSource: " "
  });

  assert.deepEqual(result, {
    name: "晚樱",
    type: "sakura",
    custom_type: "",
    status: "盛开",
    period: "3 月 · 盛开",
    location_text: "光华楼前",
    note: "早上拍摄",
    lng: 120.6418,
    lat: 31.2991,
    months_json: "[3]",
    flower_tags_json: JSON.stringify(["樱花", "校园热门"]),
    location_source: "manual-map"
  });
});

test("normalizeCreateSubmissionInput rejects invalid month", () => {
  assert.throws(
    () => normalizeCreateSubmissionInput({
      name: "晚樱",
      type: "sakura",
      month: 13,
      lng: 121.5,
      lat: 31.2
    }),
    (error) => error.code === "BAD_REQUEST" && /month must be between 1 and 12/.test(error.message)
  );
});

test("normalizeTagsJson deduplicates and trims tags", () => {
  assert.equal(
    normalizeTagsJson(JSON.stringify([" 樱花 ", "樱花", "", "校园热门"])),
    JSON.stringify(["樱花", "校园热门"])
  );
});

test("normalizeUpdateSubmissionInput preserves existing values and updates selected fields", () => {
  const existing = {
    name: "旧名称",
    type: "sakura",
    custom_type: "",
    status: "含苞",
    period: "3 月 · 含苞",
    location_text: "旧位置",
    note: "旧备注",
    lng: 121.5,
    lat: 31.2,
    months_json: "[3]",
    flower_tags_json: JSON.stringify(["樱花"]),
    deleted_at: "",
    location_source: "exif"
  };

  const result = normalizeUpdateSubmissionInput({
    status: " 盛开 ",
    month: 4,
    flowerTags: ["樱花", "校园热门"],
    deletedAt: " 2026-04-26T00:00:00.000Z "
  }, existing);

  assert.deepEqual(result, {
    name: "旧名称",
    type: "sakura",
    custom_type: "",
    status: "盛开",
    period: "3 月 · 含苞",
    location_text: "旧位置",
    note: "旧备注",
    lng: 121.5,
    lat: 31.2,
    months_json: "[4]",
    flower_tags_json: JSON.stringify(["樱花", "校园热门"]),
    deleted_at: "2026-04-26T00:00:00.000Z",
    location_source: "exif"
  });
});

test("normalizeReviewStatus accepts supported statuses and rejects unsupported ones", () => {
  assert.equal(normalizeReviewStatus(" approved "), "approved");
  assert.throws(
    () => normalizeReviewStatus("archived"),
    (error) => error.code === "BAD_REQUEST" && /reviewStatus must be pending, approved, rejected, or deleted/.test(error.message)
  );
});

test('submission rejects malformed tags, missing and out-of-range coordinates', () => {
  const input={name:'test',type:'sakura',month:3,lng:121.5,lat:31.3};
  for (const change of [{lng:181},{lat:91},{lng:''},{lat:undefined},{flowerTags:'{'},{flowerTags:'{}'},{note:'x'.repeat(2001)}]) {
    assert.throws(()=>normalizeCreateSubmissionInput({...input,...change}), error=>error.status===400);
  }
});
