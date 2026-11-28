-- 苏州大学校园物候地图 · 初始种子数据（自动生成，请勿手改）
-- 生成器：data/suda/build-seed-sql.mjs；来源与待标注清单见 data/suda/README.md
-- 说明：additive-only（INSERT ... WHERE NOT EXISTS），仅用于全新空库的 --seed-demo。

-- === 1. 花种字典：保留通用花种，新增苏大秋景树种 ===
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'sakura', '樱花', '#ec6a98', '["樱","晚樱","早樱"]', 1, 10, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'sakura');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'magnolia', '玉兰', '#9a7de7', '["白玉兰","紫玉兰"]', 1, 20, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'magnolia');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'begonia', '海棠', '#e95f6c', '["西府海棠"]', 1, 30, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'begonia');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'rape', '油菜花', '#e2b531', '["油菜"]', 1, 40, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'rape');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'peach', '桃花', '#f08a8f', '["桃"]', 1, 50, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'peach');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'plum', '梅花', '#b4628f', '["梅"]', 1, 60, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'plum');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'camellia', '山茶', '#d84f5f', '["茶花"]', 1, 70, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'camellia');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'lotus', '荷花', '#e28cb3', '["荷"]', 1, 80, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'lotus');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'osmanthus', '桂花', '#d29b2d', '["桂"]', 1, 90, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'osmanthus');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'other', '其它 / 不确定', '#6f7f8d', '["不确定","未知"]', 1, 100, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'other');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'ginkgo', '银杏', '#d9a53f', '["白果","公孙树"]', 1, 110, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'ginkgo');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'maple', '鸡爪槭', '#c0392b', '["红枫","枫叶"]', 1, 120, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'maple');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'dawn_redwood', '水杉', '#b5651d', '["落羽杉"]', 1, 130, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'dawn_redwood');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'ivy', '地锦', '#a33a4a', '["爬山虎"]', 1, 140, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'ivy');
INSERT INTO flower_types (type_key, label, color, aliases_json, is_active, sort_order, created_at, updated_at)
SELECT 'zelkova', '榉树', '#c98a2e', '["大叶榉"]', 1, 150, datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flower_types WHERE type_key = 'zelkova');

-- === 2. 校区围栏（天赐庄本部/东区/北区 + 阳澄湖 + 未来校区）===
-- 坐标来源：OpenStreetMap（Nominatim，way 407521211 / 513301275 / 505305835 / 474104779 / 914990951）
-- 已从 WGS84 转换为 GCJ-02（高德坐标），并做 6m 抽稀；围栏为数据驱动，可随时在后台增删。

-- 天赐庄校区（本部）
INSERT INTO campus_fences (campus_key, campus_name, polygon_json, is_active, updated_at)
SELECT 'tiancizhuang', '天赐庄校区（本部）', '[[120.636593,31.305222],[120.636748,31.304857],[120.637413,31.305017],[120.638042,31.303853],[120.638299,31.302872],[120.640049,31.303131],[120.640325,31.301749],[120.640109,31.301155],[120.640893,31.300777],[120.641132,31.300791],[120.641657,31.30031],[120.642658,31.299894],[120.64366,31.299767],[120.643326,31.302279],[120.642724,31.303659],[120.641604,31.308085],[120.641451,31.309239],[120.641512,31.310094],[120.640436,31.309934],[120.63866,31.30939],[120.638868,31.30834],[120.639292,31.308226],[120.639448,31.307419],[120.638433,31.307281],[120.638627,31.305797],[120.637817,31.305654],[120.637396,31.305457],[120.636593,31.305222]]', 1, datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM campus_fences WHERE campus_key = 'tiancizhuang');

-- 天赐庄校区·东区
INSERT INTO campus_fences (campus_key, campus_name, polygon_json, is_active, updated_at)
SELECT 'tiancizhuang_east', '天赐庄校区·东区', '[[120.643712,31.30198],[120.643807,31.30107],[120.644688,31.301162],[120.644721,31.300792],[120.645583,31.300959],[120.645686,31.300579],[120.645434,31.300456],[120.645647,31.300214],[120.645835,31.300253],[120.645937,31.299964],[120.646884,31.30024],[120.646822,31.300398],[120.647112,31.300491],[120.646879,31.301164],[120.647659,31.301272],[120.6473,31.302534],[120.648811,31.302821],[120.649027,31.302047],[120.648682,31.301986],[120.648725,31.301807],[120.649075,31.301861],[120.649294,31.301235],[120.649507,31.301328],[120.649485,31.301445],[120.650121,31.301466],[120.65011,31.301546],[120.650911,31.30168],[120.651056,31.301356],[120.652555,31.301463],[120.651577,31.305271],[120.647499,31.304509],[120.646346,31.304351],[120.645787,31.304089],[120.644581,31.303835],[120.644659,31.30262],[120.643813,31.302453],[120.643712,31.30198]]', 1, datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM campus_fences WHERE campus_key = 'tiancizhuang_east');

-- 天赐庄校区·北区
INSERT INTO campus_fences (campus_key, campus_name, polygon_json, is_active, updated_at)
SELECT 'tiancizhuang_north', '天赐庄校区·北区', '[[120.642849,31.314007],[120.643153,31.312782],[120.643386,31.312628],[120.643507,31.311611],[120.643692,31.311396],[120.64514,31.311696],[120.645237,31.311389],[120.647,31.311763],[120.647016,31.312449],[120.646578,31.312339],[120.64606,31.313177],[120.646328,31.313234],[120.646433,31.313319],[120.646652,31.313796],[120.648175,31.314084],[120.647739,31.315565],[120.646812,31.315362],[120.646766,31.315607],[120.645808,31.31541],[120.64573,31.315712],[120.645271,31.31562],[120.645395,31.315037],[120.644806,31.314939],[120.644704,31.315469],[120.643513,31.31529],[120.643566,31.3151],[120.643118,31.315012],[120.643287,31.314077],[120.642849,31.314007]]', 1, datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM campus_fences WHERE campus_key = 'tiancizhuang_north');

-- 阳澄湖校区
INSERT INTO campus_fences (campus_key, campus_name, polygon_json, is_active, updated_at)
SELECT 'yangchenghu', '阳澄湖校区', '[[120.674222,31.383117],[120.674255,31.382696],[120.674593,31.382541],[120.680887,31.38125],[120.681428,31.381417],[120.682853,31.382183],[120.682953,31.382344],[120.682834,31.388154],[120.682652,31.388622],[120.676527,31.388812],[120.676132,31.388088],[120.676319,31.387771],[120.675959,31.387369],[120.675376,31.386177],[120.674222,31.383117]]', 1, datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM campus_fences WHERE campus_key = 'yangchenghu');

-- 未来校区
INSERT INTO campus_fences (campus_key, campus_name, polygon_json, is_active, updated_at)
SELECT 'weilai', '未来校区', '[[120.659943,31.068671],[120.660301,31.067855],[120.661406,31.067266],[120.661104,31.065651],[120.666229,31.065149],[120.666878,31.069194],[120.667343,31.070952],[120.665636,31.071392],[120.664764,31.072233],[120.664051,31.072658],[120.661265,31.073266],[120.659943,31.068671]]', 1, datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM campus_fences WHERE campus_key = 'weilai');

-- === 3. 花点：天赐庄秋景海报 5 种 17 条（楼级坐标，待专人现场标注替换）===

-- 银杏 · 情人坡西侧 · 天赐庄·情人坡西侧
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '银杏 · 情人坡西侧', 'ginkgo', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·情人坡西侧', '原图称“情人坡西侧”，底图未检索到同名地标；当前坐标为图书馆西侧草坪的近似位置，待专人现场标注。（位置待核实）', 120.641000, 31.304200, '[10,11,12]', '', '#d9a53f', '["银杏","天赐庄","秋景","位置待核实"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '银杏 · 情人坡西侧');

-- 银杏 · 钟楼北侧 · 天赐庄·钟楼北侧
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '银杏 · 钟楼北侧', 'ginkgo', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·钟楼北侧', '钟楼 POI 向北约 40m。', 120.641234, 31.302650, '[10,11,12]', '', '#d9a53f', '["银杏","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '银杏 · 钟楼北侧');

-- 银杏 · 电子信息楼东侧 · 天赐庄·电子信息楼东侧
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '银杏 · 电子信息楼东侧', 'ginkgo', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·电子信息楼东侧', '高德“天赐庄校区电子信息学院”向东约 40m。', 120.639680, 31.303375, '[10,11,12]', '', '#d9a53f', '["银杏","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '银杏 · 电子信息楼东侧');

-- 银杏 · 逸夫楼西侧 · 天赐庄·逸夫楼西侧
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '银杏 · 逸夫楼西侧', 'ginkgo', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·逸夫楼西侧', '逸夫楼 POI 向西约 40m。', 120.639950, 31.303972, '[10,11,12]', '', '#d9a53f', '["银杏","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '银杏 · 逸夫楼西侧');

-- 鸡爪槭 · 绿波楼附近 · 天赐庄·绿波楼附近
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '鸡爪槭 · 绿波楼附近', 'maple', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·绿波楼附近', '“绿波楼”未在底图检索到，暂置本部中部待核实。（位置待核实）', 120.640800, 31.304600, '[10,11,12]', '', '#c0392b', '["鸡爪槭","天赐庄","秋景","位置待核实"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '鸡爪槭 · 绿波楼附近');

-- 鸡爪槭 · 览秀楼东侧 · 天赐庄·览秀楼东侧
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '鸡爪槭 · 览秀楼东侧', 'maple', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·览秀楼东侧', '览秀楼 POI 向东约 40m；图面写作“览秀楼”，清单作“揽秀楼”。', 120.640760, 31.302569, '[10,11,12]', '', '#c0392b', '["鸡爪槭","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '鸡爪槭 · 览秀楼东侧');

-- 鸡爪槭 · 钟楼北侧 · 天赐庄·钟楼北侧
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '鸡爪槭 · 钟楼北侧', 'maple', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·钟楼北侧', '钟楼 POI 向北约 50m（与银杏点错开）。', 120.641234, 31.302750, '[10,11,12]', '', '#c0392b', '["鸡爪槭","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '鸡爪槭 · 钟楼北侧');

-- 鸡爪槭 · 维格堂东侧 · 天赐庄·维格堂东侧
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '鸡爪槭 · 维格堂东侧', 'maple', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·维格堂东侧', '维格堂 POI 向东约 40m。', 120.641270, 31.301404, '[10,11,12]', '', '#c0392b', '["鸡爪槭","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '鸡爪槭 · 维格堂东侧');

-- 水杉 · 子实堂附近 · 天赐庄·子实堂附近
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '水杉 · 子实堂附近', 'dawn_redwood', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·子实堂附近', '子实堂 POI 位置。', 120.641824, 31.301684, '[10,11,12]', '', '#b5651d', '["水杉","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '水杉 · 子实堂附近');

-- 水杉 · 排球场附近 · 天赐庄·排球场附近
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '水杉 · 排球场附近', 'dawn_redwood', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·排球场附近', '高德“户外排球场” POI 位置。', 120.641775, 31.302425, '[10,11,12]', '', '#b5651d', '["水杉","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '水杉 · 排球场附近');

-- 水杉 · 尊师轩附近 · 天赐庄·尊师轩附近
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '水杉 · 尊师轩附近', 'dawn_redwood', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·尊师轩附近', '尊师轩 POI 位置。', 120.642545, 31.303016, '[10,11,12]', '', '#b5651d', '["水杉","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '水杉 · 尊师轩附近');

-- 水杉 · 怡远楼附近 · 天赐庄·怡远楼附近
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '水杉 · 怡远楼附近', 'dawn_redwood', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·怡远楼附近', '怡远楼 POI 位置。', 120.639820, 31.306143, '[10,11,12]', '', '#b5651d', '["水杉","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '水杉 · 怡远楼附近');

-- 地锦 · 子实堂附近 · 天赐庄·子实堂附近
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '地锦 · 子实堂附近', 'ivy', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·子实堂附近', '与同址水杉点错开约 5m（原图两种地点完全重复，位置无法进一步区分）。', 120.641874, 31.301684, '[10,11,12]', '', '#a33a4a', '["地锦","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '地锦 · 子实堂附近');

-- 地锦 · 排球场附近 · 天赐庄·排球场附近
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '地锦 · 排球场附近', 'ivy', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·排球场附近', '与同址水杉点错开约 5m。', 120.641825, 31.302425, '[10,11,12]', '', '#a33a4a', '["地锦","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '地锦 · 排球场附近');

-- 地锦 · 尊师轩附近 · 天赐庄·尊师轩附近
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '地锦 · 尊师轩附近', 'ivy', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·尊师轩附近', '与同址水杉点错开约 5m。', 120.642595, 31.303016, '[10,11,12]', '', '#a33a4a', '["地锦","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '地锦 · 尊师轩附近');

-- 地锦 · 怡远楼附近 · 天赐庄·怡远楼附近
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '地锦 · 怡远楼附近', 'ivy', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·怡远楼附近', '与同址水杉点错开约 5m。', 120.639870, 31.306143, '[10,11,12]', '', '#a33a4a', '["地锦","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '地锦 · 怡远楼附近');

-- 榉树 · 红楼会议中心附近 · 天赐庄·红楼会议中心附近
INSERT INTO flowers (
  name, type, custom_type, status, period, bloom_days, location_text, note,
  lng, lat, months_json, image_url, marker_color, flower_tags_json,
  location_source, source_kind, deleted_at, created_at, updated_at
)
SELECT '榉树 · 红楼会议中心附近', 'zelkova', '', '观赏中', '10–12 月 · 观赏期', 60, '天赐庄·红楼会议中心附近', '红楼会议中心 POI 位置；原图该处被引线遮挡，文字部分可辨。', 120.641468, 31.303771, '[10,11,12]', '', '#c98a2e', '["榉树","天赐庄","秋景"]', 'manual-map', 'seed', '', datetime('now'), datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM flowers WHERE source_kind = 'seed' AND name = '榉树 · 红楼会议中心附近');

