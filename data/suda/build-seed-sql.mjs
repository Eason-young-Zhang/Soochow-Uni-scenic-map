#!/usr/bin/env node
// 生成 server/src/sql/seed.sql —— 苏大版初始数据（天赐庄秋景海报 17 条 + 校区围栏 + 花种字典）
// 数据源：./fences.json（OSM 边界，WGS84→GCJ-02）、./points.json（DSH 逐字抄录 + 高德 POI 校准）
// 用法：node data/suda/build-seed-sql.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const fences = JSON.parse(fs.readFileSync(path.join(here, "fences.json"), "utf8")).fences;
const pointData = JSON.parse(fs.readFileSync(path.join(here, "points.json"), "utf8"));
const q = (v) => "'" + String(v).replace(/'/g, "''") + "'";
const n = (v) => Number(v).toFixed(6);

const legacyTypes = [
  ["sakura", "樱花", "#ec6a98", '["樱","晚樱","早樱"]', 10],
  ["magnolia", "玉兰", "#9a7de7", '["白玉兰","紫玉兰"]', 20],
  ["begonia", "海棠", "#e95f6c", '["西府海棠"]', 30],
  ["rape", "油菜花", "#e2b531", '["油菜"]', 40],
  ["peach", "桃花", "#f08a8f", '["桃"]', 50],
  ["plum", "梅花", "#b4628f", '["梅"]', 60],
  ["camellia", "山茶", "#d84f5f", '["茶花"]', 70],
  ["lotus", "荷花", "#e28cb3", '["荷"]', 80],
  ["osmanthus", "桂花", "#d29b2d", '["桂"]', 90],
  ["other", "其它 / 不确定", "#6f7f8d", '["不确定","未知"]', 100]
];
const newTypes = pointData.types.map((t, i) => [t.key, t.label, t.color, JSON.stringify(t.aliases || []), 110 + i * 10]);

const lines = [];
lines.push("-- 苏州大学校园物候地图 · 初始种子数据（自动生成，请勿手改）");
lines.push("-- 生成器：data/suda/build-seed-sql.mjs；来源与待标注清单见 data/suda/README.md");
lines.push("-- 说明：additive-only（INSERT ... WHERE NOT EXISTS），仅用于全新空库的 --seed-demo。");
lines.push("");
lines.push("-- === 1. 花种字典：保留通用花种，新增苏大秋景树种 ===");
for (const t of legacyTypes.concat(newTypes)) {
  const key = t[0], label = t[1], color = t[2], aliases = t[3], sort = t[4];
  lines.push("INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)");
  lines.push("SELECT " + q(key) + ", " + q(label) + ", " + q(color) + ", " + q(aliases) + ", 1, " + sort + ", datetime('now'), datetime('now')");
  lines.push("WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = " + q(key) + ");");
}
lines.push("");
lines.push("-- === 2. 校区围栏（天赐庄本部/东区/北区 + 阳澄湖 + 未来校区）===");
lines.push("-- 坐标来源：OpenStreetMap（Nominatim，way 407521211 / 513301275 / 505305835 / 474104779 / 914990951）");
lines.push("-- 已从 WGS84 转换为 GCJ-02（高德坐标），并做 6m 抽稀；围栏为数据驱动，可随时在后台增删。");
for (const f of fences) {
  const poly = JSON.stringify(f.polygon.map((p) => [Number(n(p[0])), Number(n(p[1]))]));
  lines.push("");
  lines.push("-- " + f.name);
  lines.push("INSERT INTO campus_fences (campus_key, campus_name, polygon_json, is_active, updated_at)");
  lines.push("SELECT " + q(f.key) + ", " + q(f.name) + ", " + q(poly) + ", 1, datetime('now')");
  lines.push("WHERE NOT EXISTS (SELECT 1 FROM campus_fences WHERE campus_key = " + q(f.key) + ");");
}
lines.push("");
lines.push("-- === 3. 花点：天赐庄秋景海报 5 种 17 条（楼级坐标，待专人现场标注替换）===");
for (const p of pointData.points) {
  const tags = [p.speciesLabel, "天赐庄", "秋景"];
  if (p.confidence === "pending") tags.push("位置待核实");
  const note = p.note + (p.confidence === "pending" ? "（位置待核实）" : "");
  const color = (pointData.types.find((t) => t.key === p.species) || {}).color || "#888888";
  lines.push("");
  lines.push("-- " + p.name + " · " + p.locationText);
  lines.push("INSERT INTO flowers (");
  lines.push("  name, type, custom_type, status, period, bloom_days, location_text, note,");
  lines.push("  lng, lat, months_json, image_url, marker_color, flower_tags_json,");
  lines.push("  location_source, source_kind, deleted_at, created_at, updated_at");
  lines.push(")");
  lines.push(
    "SELECT " + q(p.name) + ", " + q(p.species) + ", '', " + q(p.status) + ", " + q(p.period) + ", " + p.bloomDays + ", " +
    q(p.locationText) + ", " + q(note) + ", " + n(p.lng) + ", " + n(p.lat) + ", " + q(JSON.stringify(p.months)) + ", " +
    q(p.image) + ", " + q(color) + ", " + q(JSON.stringify(tags)) + ", 'manual-map', 'seed', '', datetime('now'), datetime('now')"
  );
  lines.push("WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = " + q(p.name) + ");");
}
lines.push("");
fs.mkdirSync(path.join(root, "server/src/sql"), { recursive: true });
fs.writeFileSync(path.join(root, "server/src/sql/seed.sql"), lines.join("\n") + "\n", "utf8");
console.log("seed.sql written:", path.join(root, "server/src/sql/seed.sql"), "points:", pointData.points.length, "fences:", fences.length);
