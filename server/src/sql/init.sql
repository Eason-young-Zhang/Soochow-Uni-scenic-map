CREATE TABLE IF NOT EXISTS flowers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  custom_type TEXT,
  status TEXT,
  period TEXT,
  bloom_days INTEGER NOT NULL DEFAULT 30,
  location_text TEXT,
  note TEXT,
  lng REAL NOT NULL,
  lat REAL NOT NULL,
  months_json TEXT NOT NULL,
  image_url TEXT,
  marker_color TEXT DEFAULT '',
  dominant_color TEXT DEFAULT '',
  flower_tags_json TEXT DEFAULT '[]',
  submission_id INTEGER,
  location_source TEXT,
  source_kind TEXT NOT NULL DEFAULT 'seed',
  deleted_at TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flower_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  flower_id INTEGER NOT NULL,
  image_url TEXT NOT NULL,
  thumbnail_url TEXT,
  marker_url TEXT,
  card_url TEXT,
  is_thumbnail INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (flower_id) REFERENCES flowers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_flower_images_flower_id ON flower_images(flower_id);
CREATE INDEX IF NOT EXISTS idx_flower_images_thumb ON flower_images(flower_id, is_thumbnail DESC, sort_order ASC, id ASC);

CREATE TABLE IF NOT EXISTS submissions (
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

CREATE TABLE IF NOT EXISTS submission_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id INTEGER NOT NULL,
  image_url TEXT NOT NULL,
  thumbnail_url TEXT,
  marker_url TEXT,
  card_url TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  original_name TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_submission_images_submission_id ON submission_images(submission_id);
CREATE INDEX IF NOT EXISTS idx_submission_images_primary ON submission_images(submission_id, is_primary DESC, sort_order ASC, id ASC);

-- Data integrity indexes for submission <-> flower linkage.
CREATE UNIQUE INDEX IF NOT EXISTS idx_flowers_submission_id_unique
ON flowers(submission_id)
WHERE submission_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_submissions_approved_flower_id
ON submissions(approved_flower_id)
WHERE approved_flower_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS flower_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type_key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '',
  aliases_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campus_fences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campus_key TEXT NOT NULL UNIQUE,
  campus_name TEXT NOT NULL,
  polygon_json TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
