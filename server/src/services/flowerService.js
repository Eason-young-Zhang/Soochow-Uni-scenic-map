// 花点核心服务：处理花点 CRUD、图片编排、审核映射与轻量/详情数据组装。
const { getDb } = require("../db");
const { getObservationCover } = require("./publicObservationsService");
const { isMediaBlocked } = require("./mediaAccessService");
const {
  cleanupProcessedImage,
  imageFamilyUrls,
  computeDominantColorFromImageUrl,
  deriveCardUrl,
  deriveMarkerIconUrl,
  deriveThumbnailUrl,
  ensureCardImageForImage,
  ensureMarkerIconForImage,
  processUploadedImage
} = require("./imageService");
const { getCurrentWeather } = require("./weatherService");
const { computeFlowerPhenology } = require("./phenologyService");

const MAX_FLOWER_IMAGES = 9;

function cleanupUnreferencedImage(url) {
  const urls = imageFamilyUrls(url);
  if (!urls.length) return;
  const placeholders = urls.map(() => '?').join(',');
  const tables = {submissions:['image_url'], flowers:['image_url'], flower_images:['image_url','thumbnail_url','marker_url','card_url'], submission_images:['image_url','thumbnail_url','marker_url','card_url']};
  for (const [table, columns] of Object.entries(tables)) {
    const condition = columns.map(column => `${column} IN (${placeholders})`).join(' OR ');
    if (getDb().prepare(`SELECT 1 FROM ${table} WHERE ${condition} LIMIT 1`).get(...columns.flatMap(() => urls))) return;
  }
  cleanupProcessedImage(url);
}

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  error.code = "BAD_REQUEST";
  return error;
}

function notFound(message) {
  const error = new Error(message);
  error.status = 404;
  error.code = "NOT_FOUND";
  return error;
}

function toNumber(value, fieldName) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw badRequest(`${fieldName} must be a valid number`);
  }
  return parsed;
}

function normalizeMonthsInput(rawMonths) {
  const input = Array.isArray(rawMonths)
    ? rawMonths
    : JSON.parse(typeof rawMonths === "string" && rawMonths.trim() ? rawMonths : "[]");

  const months = Array.from(new Set(input.map((month) => Number(month))))
    .filter((month) => Number.isInteger(month) && month >= 1 && month <= 12)
    .sort((a, b) => a - b);

  if (!months.length) {
    throw badRequest("months must contain at least one month between 1 and 12");
  }

  return JSON.stringify(months);
}

function normalizeTagsInput(rawTags) {
  const input = Array.isArray(rawTags)
    ? rawTags
    : JSON.parse(typeof rawTags === "string" && rawTags.trim() ? rawTags : "[]");

  return JSON.stringify(
    Array.from(new Set(input
      .map((tag) => String(tag || "").trim())
      .filter(Boolean)))
  );
}

function estimateBloomDaysFromMonths(rawMonthsJson) {
  try {
    const months = JSON.parse(rawMonthsJson || "[]");
    if (Array.isArray(months) && months.length) {
      return Math.max(7, Math.min(180, months.length * 30));
    }
  } catch (error) {
    // fall through
  }
  return 30;
}

function normalizeBloomDays(value, fallbackDays) {
  if (value === undefined || value === null || value === "") return fallbackDays;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw badRequest("bloomDays must be a valid number");
  }
  return Math.max(1, Math.min(365, Math.round(parsed)));
}

function listImagesForFlower(flowerId) {
  const rows = getDb()
    .prepare(`
      SELECT id, flower_id, image_url, thumbnail_url, marker_url, card_url, is_thumbnail, sort_order, created_at
      FROM flower_images
      WHERE flower_id = ?
      ORDER BY is_thumbnail DESC, sort_order ASC, id ASC
    `)
    .all(flowerId);
  return rows.map((row) => ({
    id: row.id,
    flowerId: row.flower_id,
    imageUrl: row.image_url,
    thumbnailUrl: row.thumbnail_url || row.card_url || deriveCardUrl(row.image_url),
    markerUrl: row.marker_url || row.thumbnail_url || deriveThumbnailUrl(row.image_url),
    cardUrl: row.card_url || row.thumbnail_url || deriveCardUrl(row.image_url),
    isThumbnail: Boolean(row.is_thumbnail),
    sortOrder: row.sort_order || 0,
    createdAt: row.created_at
  }));
}

function ensureLegacyImageSeeded(row) {
  if (!row || !row.id || !row.image_url) return;
  const db = getDb();
  const exists = db
    .prepare("SELECT id FROM flower_images WHERE flower_id = ? LIMIT 1")
    .get(row.id);
  if (exists) return;
  db.prepare(`
    INSERT INTO flower_images (flower_id, image_url, thumbnail_url, marker_url, card_url, is_thumbnail, sort_order, created_at)
    VALUES (?, ?, ?, ?, ?, 1, 0, ?)
  `).run(
    row.id,
    row.image_url,
    deriveThumbnailUrl(row.image_url),
    deriveThumbnailUrl(row.image_url),
    deriveCardUrl(row.image_url),
    row.created_at || new Date().toISOString()
  );
}

function mapFlower(row) {
  const images = listImagesForFlower(row.id).filter(item => !isMediaBlocked(item.imageUrl));
  const thumbnail = images.find(item => item.id === row.cover_image_id) || getObservationCover(getDb(), row.id) || images.find((item) => item.isThumbnail) || images[0] || null;
  const coverImageUrl = thumbnail ? thumbnail.imageUrl : (isMediaBlocked(row.image_url) ? "" : row.image_url || "");
  const imageUrls = images.map((item) => item.imageUrl);
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    customType: row.custom_type,
    status: row.status,
    period: row.period,
    bloomDays: Number(row.bloom_days) || estimateBloomDaysFromMonths(row.months_json),
    locationText: row.location_text,
    note: row.note,
    lng: row.lng,
    lat: row.lat,
    months: JSON.parse(row.months_json || "[]"),
    imageUrl: coverImageUrl,
    coverImageUrl,
    thumbnailUrl: thumbnail ? thumbnail.thumbnailUrl : deriveThumbnailUrl(coverImageUrl),
    markerUrl: thumbnail ? thumbnail.markerUrl : deriveThumbnailUrl(coverImageUrl),
    cardUrl: thumbnail ? thumbnail.cardUrl : deriveCardUrl(coverImageUrl),
    images: images.map((item) => ({
      id: item.id,
      imageUrl: item.imageUrl,
      thumbnailUrl: item.thumbnailUrl,
      markerUrl: item.markerUrl,
      cardUrl: item.cardUrl,
      isThumbnail: item.isThumbnail
    })),
    galleryImages: images.map((item) => ({
      id: item.id,
      imageUrl: item.imageUrl,
      thumbnailUrl: item.thumbnailUrl,
      markerUrl: item.markerUrl,
      cardUrl: item.cardUrl,
      isThumbnail: item.isThumbnail
    })),
    imageUrls,
    markerColor: row.marker_color || "",
    dominantColor: row.dominant_color || "",
    flowerTags: JSON.parse(row.flower_tags_json || "[]"),
    submissionId: row.submission_id || null,
    locationSource: row.location_source,
    sourceKind: row.source_kind,
    deletedAt: row.deleted_at || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function safeGetWeatherSnapshot() {
  try {
    return await getCurrentWeather();
  } catch (error) {
    return null;
  }
}

function attachPhenology(item, weatherSnapshot, now = new Date()) {
  const row = getDb().prepare("SELECT profile_json FROM flower_types WHERE type_key=? AND is_active=1").get(item.type);
  const profile = row?.profile_json ? JSON.parse(row.profile_json) : {};
  const flower = Object.keys(profile).length ? { ...item, phenologyProfile: profile } : item;
  return {
    ...item,
    phenology: computeFlowerPhenology({
      flower,
      weather: weatherSnapshot,
      now
    })
  };
}

async function listFlowers({ includeDeleted = false } = {}) {
  const rows = includeDeleted
    ? getDb().prepare("SELECT * FROM flowers ORDER BY id DESC").all()
    : getDb().prepare("SELECT * FROM flowers WHERE COALESCE(deleted_at, '') = '' AND COALESCE(removed_at, '') = '' ORDER BY id DESC").all();
  const now = new Date();
  const weatherSnapshot = await safeGetWeatherSnapshot();
  return rows.map((row) => attachPhenology(mapFlower(row), weatherSnapshot, now));
}

async function listFlowersMapLite({ includeDeleted = false } = {}) {
  const rows = includeDeleted
    ? getDb().prepare("SELECT * FROM flowers ORDER BY id DESC").all()
    : getDb().prepare("SELECT * FROM flowers WHERE COALESCE(deleted_at, '') = '' AND COALESCE(removed_at, '') = '' ORDER BY id DESC").all();
  const now = new Date();
  const weatherSnapshot = await safeGetWeatherSnapshot();
  return rows.map((row) => {
    const images = listImagesForFlower(row.id).filter(item => !isMediaBlocked(item.imageUrl));
    const thumbnail = images.find(item => item.id === row.cover_image_id) || getObservationCover(getDb(), row.id) || images.find((item) => item.isThumbnail) || images[0] || null;
    const imageUrl = thumbnail ? String(thumbnail.imageUrl || "").trim() : (isMediaBlocked(row.image_url) ? "" : String(row.image_url || "").trim());
    const base = {
      id: row.id,
      name: row.name,
      type: row.type,
      customType: row.custom_type,
      status: row.status,
      period: row.period,
      bloomDays: Number(row.bloom_days) || estimateBloomDaysFromMonths(row.months_json),
      locationText: row.location_text,
      note: row.note,
      lng: row.lng,
      lat: row.lat,
      months: JSON.parse(row.months_json || "[]"),
      flowerTags: JSON.parse(row.flower_tags_json || "[]"),
      imageUrl,
      markerColor: row.marker_color || "",
      dominantColor: row.dominant_color || "",
      markerUrl: thumbnail ? String(thumbnail.markerUrl || "") : (deriveMarkerIconUrl(imageUrl) || deriveThumbnailUrl(imageUrl) || ""),
      cardUrl: thumbnail ? String(thumbnail.cardUrl || "") : (deriveCardUrl(imageUrl) || deriveThumbnailUrl(imageUrl) || ""),
      thumbnailUrl: thumbnail ? String(thumbnail.thumbnailUrl || "") : (deriveThumbnailUrl(imageUrl) || ""),
      submissionId: row.submission_id || null,
      locationSource: row.location_source,
      sourceKind: row.source_kind,
      reviewStatus: row.source_kind === "submission-approved" ? "approved" : "",
      deletedAt: row.deleted_at || "",
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
    return attachPhenology(base, weatherSnapshot, now);
  });
}

async function getFlowerById({ id, includeDeleted = false }) {
  const row = getDb().prepare("SELECT * FROM flowers WHERE id = ?").get(id);
  if (!row || (!includeDeleted && (String(row.deleted_at || "").trim() || String(row.removed_at || "").trim()))) throw notFound("flower not found");
  const weatherSnapshot = await safeGetWeatherSnapshot();
  return attachPhenology(mapFlower(row), weatherSnapshot, new Date());
}

function createFlower({ body }) {
  const db = getDb();
  const now = new Date().toISOString();
  const name = String(body.name || "").trim();
  const type = String(body.type || "").trim();

  if (!name) throw badRequest("name is required");
  if (!type) throw badRequest("type is required");
  const monthsJson = normalizeMonthsInput(body.months);

  const result = db.prepare(`
    INSERT INTO flowers (
      name, type, custom_type, status, period, bloom_days, location_text, note,
      lng, lat, months_json, image_url, marker_color, location_source, source_kind,
      dominant_color,
      flower_tags_json,
      created_at, updated_at
    ) VALUES (
      @name, @type, @custom_type, @status, @period, @bloom_days, @location_text, @note,
      @lng, @lat, @months_json, @image_url, @marker_color, @location_source, @source_kind,
      @dominant_color,
      @flower_tags_json,
      @created_at, @updated_at
    )
  `).run({
    name,
    type,
    custom_type: String(body.customType || "").trim(),
    status: String(body.status || "").trim(),
    period: String(body.period || "").trim(),
    bloom_days: normalizeBloomDays(body.bloomDays, estimateBloomDaysFromMonths(monthsJson)),
    location_text: String(body.locationText || "").trim(),
    note: String(body.note || "").trim(),
    lng: toNumber(body.lng, "lng"),
    lat: toNumber(body.lat, "lat"),
    months_json: monthsJson,
    image_url: String(body.imageUrl || "").trim(),
    marker_color: String(body.markerColor || "").trim(),
    dominant_color: String(body.dominantColor || "").trim(),
    flower_tags_json: normalizeTagsInput(body.flowerTags),
    location_source: String(body.locationSource || "admin").trim(),
    source_kind: String(body.sourceKind || "admin").trim(),
    deleted_at: "",
    created_at: now,
    updated_at: now
  });

  const row = db.prepare("SELECT * FROM flowers WHERE id = ?").get(result.lastInsertRowid);
  return mapFlower(row);
}

function updateFlower({ id, body }) {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM flowers WHERE id = ?").get(id);
  if (!existing) {
    throw notFound("flower not found");
  }

  const updatedAt = new Date().toISOString();
  const monthsJson = body.months === undefined ? existing.months_json : normalizeMonthsInput(body.months);
  db.prepare(`
    UPDATE flowers
    SET
      name = @name,
      type = @type,
      custom_type = @custom_type,
      status = @status,
      period = @period,
      bloom_days = @bloom_days,
      location_text = @location_text,
      note = @note,
      lng = @lng,
      lat = @lat,
      months_json = @months_json,
      image_url = @image_url,
      marker_color = @marker_color,
      dominant_color = @dominant_color,
      flower_tags_json = @flower_tags_json,
      location_source = @location_source,
      source_kind = @source_kind,
      deleted_at = @deleted_at,
      updated_at = @updated_at,
      version = version + 1
    WHERE id = @id
  `).run({
    id,
    name: String(body.name || existing.name).trim(),
    type: String(body.type || existing.type).trim(),
    custom_type: String(body.customType ?? existing.custom_type ?? "").trim(),
    status: String(body.status ?? existing.status ?? "").trim(),
    period: String(body.period ?? existing.period ?? "").trim(),
    bloom_days: normalizeBloomDays(body.bloomDays, Number(existing.bloom_days) || estimateBloomDaysFromMonths(monthsJson)),
    location_text: String(body.locationText ?? existing.location_text ?? "").trim(),
    note: String(body.note ?? existing.note ?? "").trim(),
    lng: body.lng === undefined ? existing.lng : toNumber(body.lng, "lng"),
    lat: body.lat === undefined ? existing.lat : toNumber(body.lat, "lat"),
    months_json: monthsJson,
    image_url: String(body.imageUrl ?? existing.image_url ?? "").trim(),
    marker_color: String(body.markerColor ?? existing.marker_color ?? "").trim(),
    dominant_color: String(body.dominantColor ?? existing.dominant_color ?? "").trim(),
    flower_tags_json: body.flowerTags === undefined ? (existing.flower_tags_json || "[]") : normalizeTagsInput(body.flowerTags),
    location_source: String(body.locationSource ?? existing.location_source ?? "").trim(),
    source_kind: String(body.sourceKind ?? existing.source_kind ?? "seed").trim(),
    deleted_at: body.deletedAt === undefined ? (existing.deleted_at || "") : String(body.deletedAt || "").trim(),
    updated_at: updatedAt
  });

  const row = db.prepare("SELECT * FROM flowers WHERE id = ?").get(id);
  return mapFlower(row);
}

async function addFlowerImage({ id, file }) {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM flowers WHERE id = ?").get(id);
  if (!existing) {
    throw notFound("flower not found");
  }
  const currentCount = db.prepare("SELECT COUNT(*) AS count FROM flower_images WHERE flower_id = ?").get(id).count;
  if (currentCount >= MAX_FLOWER_IMAGES) {
    throw badRequest(`each flower can only have up to ${MAX_FLOWER_IMAGES} images`);
  }

  if (!file) throw badRequest("An image file is required");
  const image = await processUploadedImage(file);
  try {
    const dominantColor = await computeDominantColorFromImageUrl(image.cardUrl || image.imageUrl);
    const now = new Date().toISOString();
    db.transaction(() => {
      // Recheck after async image processing: another request may have filled the gallery.
      const currentFlower = db.prepare("SELECT * FROM flowers WHERE id = ?").get(id);
      if (!currentFlower) throw notFound("flower not found");
      ensureLegacyImageSeeded(currentFlower);
      const count = db.prepare("SELECT COUNT(*) AS count FROM flower_images WHERE flower_id = ?").get(id).count;
      if (count >= MAX_FLOWER_IMAGES) throw badRequest(`each flower can only have up to ${MAX_FLOWER_IMAGES} images`);
      const nextIsThumbnail = !db.prepare("SELECT id FROM flower_images WHERE flower_id = ? AND is_thumbnail = 1 LIMIT 1").get(id);
      const maxSort = db.prepare("SELECT MAX(sort_order) AS n FROM flower_images WHERE flower_id = ?").get(id).n;
      const inserted = db.prepare(`INSERT INTO flower_images (flower_id,image_url,thumbnail_url,marker_url,card_url,is_thumbnail,sort_order,created_at)
        VALUES (?,?,?,?,?,?,?,?)`).run(id,image.imageUrl,image.thumbnailUrl,image.markerUrl,image.cardUrl,nextIsThumbnail?1:0,maxSort===null?0:maxSort+1,now);
      if (nextIsThumbnail) {
        // 与 v2 对齐：v1 设置主图同样写 cover_image_id 并推进花点版本，避免“操作成功但公开主图不变”。
        db.prepare("UPDATE flowers SET image_url = ?, cover_image_id = ?, dominant_color = ?, version = version + 1, updated_at = ? WHERE id = ?")
          .run(image.imageUrl, Number(inserted.lastInsertRowid), dominantColor, now, id);
      } else {
        db.prepare("UPDATE flowers SET updated_at = ? WHERE id = ?").run(now,id);
      }
    })();
    return mapFlower(db.prepare("SELECT * FROM flowers WHERE id = ?").get(id));
  } catch(error) {
    cleanupUnreferencedImage(image.imageUrl);
    throw error;
  }
}

async function setFlowerThumbnail({ id, imageId }) {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM flowers WHERE id = ?").get(id);
  if (!existing) throw notFound("flower not found");
  const image = db.prepare("SELECT * FROM flower_images WHERE id = ? AND flower_id = ?").get(imageId, id);
  if (!image) throw notFound("flower image not found");
  const now = new Date().toISOString();
  const dominantColor = await computeDominantColorFromImageUrl(image.thumbnail_url || deriveThumbnailUrl(image.image_url));
  const tx = db.transaction(() => {
    db.prepare("UPDATE flower_images SET is_thumbnail = 0 WHERE flower_id = ?").run(id);
    db.prepare("UPDATE flower_images SET is_thumbnail = 1 WHERE id = ?").run(imageId);
    db.prepare("UPDATE flowers SET image_url = ?, cover_image_id = ?, dominant_color = ?, version = version + 1, updated_at = ? WHERE id = ?")
      .run(image.image_url, imageId, dominantColor, now, id);
  });
  tx();
  return mapFlower(db.prepare("SELECT * FROM flowers WHERE id = ?").get(id));
}

async function deleteFlowerImage({ id, imageId }) {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM flowers WHERE id = ?").get(id);
  if (!existing) throw notFound("flower not found");
  const image = db.prepare("SELECT * FROM flower_images WHERE id = ? AND flower_id = ?").get(imageId, id);
  if (!image) throw notFound("flower image not found");
  const now = new Date().toISOString();
  let nextDominantColor = "";
  let nextThumbImageUrl = "";
  const previewNextThumb = db.prepare(`
    SELECT id, image_url, thumbnail_url, marker_url, card_url
    FROM flower_images
    WHERE flower_id = ? AND id != ?
    ORDER BY sort_order ASC, id ASC
    LIMIT 1
  `).get(id, imageId);
  if (previewNextThumb) {
    nextThumbImageUrl = String(previewNextThumb.image_url || "");
    nextDominantColor = await computeDominantColorFromImageUrl(previewNextThumb.thumbnail_url || deriveThumbnailUrl(previewNextThumb.image_url));
  }
  const wasCover = Number(existing.cover_image_id) === Number(imageId);
  const nextCoverId = wasCover ? null : (existing.cover_image_id ?? null);
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM flower_images WHERE id = ?").run(imageId);
    const nextThumb = db.prepare(`
      SELECT id, image_url
      FROM flower_images
      WHERE flower_id = ?
      ORDER BY sort_order ASC, id ASC
      LIMIT 1
    `).get(id);
    if (nextThumb) {
      db.prepare("UPDATE flower_images SET is_thumbnail = 0 WHERE flower_id = ?").run(id);
      db.prepare("UPDATE flower_images SET is_thumbnail = 1 WHERE id = ?").run(nextThumb.id);
      db.prepare("UPDATE flowers SET image_url = ?, cover_image_id = ?, dominant_color = ?, version = version + 1, updated_at = ? WHERE id = ?").run(
        nextThumbImageUrl || nextThumb.image_url,
        nextCoverId,
        nextDominantColor,
        now,
        id
      );
    } else {
      db.prepare("UPDATE flowers SET image_url = '', cover_image_id = NULL, dominant_color = '', version = version + 1, updated_at = ? WHERE id = ?").run(now, id);
    }
  });
  tx();
  cleanupUnreferencedImage(image.image_url);
  return mapFlower(db.prepare("SELECT * FROM flowers WHERE id = ?").get(id));
}

async function updateFlowerImage({ id, file }) {
  // Backward-compatible endpoint: upload one image and append to gallery.
  return addFlowerImage({ id, file });
}

// 历史库维护入口：仓库内无调用方，保留给 stable/旧库回填 64/256 派生图使用。
async function backfillMarkerIcons({ limit = 500 } = {}) {
  const db = getDb();
  const rows = db.prepare(`
    SELECT id, image_url, thumbnail_url, marker_url, card_url
    FROM flower_images
    WHERE COALESCE(marker_url, '') = '' OR COALESCE(card_url, '') = ''
    ORDER BY id ASC
    LIMIT ?
  `).all(Math.max(1, Number(limit) || 500));
  if (!rows.length) return 0;
  const updateStmt = db.prepare("UPDATE flower_images SET marker_url = ?, card_url = ? WHERE id = ?");
  let updated = 0;
  for (const row of rows) {
    try {
      const markerUrl = await ensureMarkerIconForImage({
        imageUrl: row.image_url,
        thumbnailUrl: row.thumbnail_url,
        markerUrl: row.marker_url
      });
      const cardUrl = await ensureCardImageForImage({
        imageUrl: row.image_url,
        thumbnailUrl: row.thumbnail_url,
        cardUrl: row.card_url
      });
      if (!markerUrl && !cardUrl) continue;
      updateStmt.run(
        markerUrl || row.marker_url || "",
        cardUrl || row.card_url || "",
        row.id
      );
      updated += 1;
    } catch (error) {
      // Ignore single-row failures to keep backfill resilient.
    }
  }
  return updated;
}

function insertFlowerFromSubmission(submission) {
  const db = getDb();
  const now = new Date().toISOString();
  const bloomDays = normalizeBloomDays(
    undefined,
    estimateBloomDaysFromMonths(submission.months_json)
  );
  const insertFlowerStmt = db.prepare(`
    INSERT INTO flowers (
      name, type, custom_type, status, period, bloom_days, location_text, note,
      lng, lat, months_json, image_url, marker_color, location_source, source_kind,
      dominant_color,
      flower_tags_json, submission_id,
      created_at, updated_at
    ) VALUES (
      @name, @type, @custom_type, @status, @period, @bloom_days, @location_text, @note,
      @lng, @lat, @months_json, @image_url, @marker_color, @location_source, @source_kind,
      @dominant_color,
      @flower_tags_json, @submission_id,
      @created_at, @updated_at
    )
  `);
  const insertImageStmt = db.prepare(`
    INSERT INTO flower_images (flower_id, image_url, thumbnail_url, marker_url, card_url, is_thumbnail, sort_order, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const hasImagesStmt = db.prepare("SELECT id FROM flower_images WHERE flower_id = ? LIMIT 1");
  const getSubmissionImagesStmt = db.prepare(`
    SELECT image_url, thumbnail_url, marker_url, card_url, is_primary, sort_order
    FROM submission_images
    WHERE submission_id = ?
    ORDER BY is_primary DESC, sort_order ASC, id ASC
  `);
  const getFlowerByIdStmt = db.prepare("SELECT id, submission_id FROM flowers WHERE id = ?");
  const getFlowerBySubmissionStmt = db.prepare("SELECT id FROM flowers WHERE submission_id = ? ORDER BY id DESC LIMIT 1");
  const updateSubmissionApprovedFlowerStmt = db.prepare("UPDATE submissions SET approved_flower_id = ? WHERE id = ?");
  const tx = db.transaction(() => {
    const basePayload = {
      name: submission.name,
      type: submission.type,
      custom_type: submission.custom_type,
      status: submission.status,
      period: submission.period,
      bloom_days: bloomDays,
      location_text: submission.location_text,
      note: submission.note,
      lng: submission.lng,
      lat: submission.lat,
      months_json: submission.months_json,
      image_url: submission.image_url,
      marker_color: "",
      dominant_color: "",
      flower_tags_json: submission.flower_tags_json || "[]",
      location_source: submission.location_source,
      source_kind: "submission-approved",
      submission_id: submission.id,
      created_at: now,
      updated_at: now
    };
    let flowerId = Number(submission.approved_flower_id) || 0;
    let linkedFlower = flowerId > 0 ? getFlowerByIdStmt.get(flowerId) : null;
    if (linkedFlower && Number(linkedFlower.submission_id || 0) > 0 && Number(linkedFlower.submission_id) !== Number(submission.id)) {
      // Defensive fallback: avoid hijacking a flower already linked to another submission.
      linkedFlower = null;
      flowerId = 0;
    }
    if (!linkedFlower) {
      const bySubmission = getFlowerBySubmissionStmt.get(submission.id);
      if (bySubmission && Number(bySubmission.id) > 0) {
        flowerId = Number(bySubmission.id);
        linkedFlower = getFlowerByIdStmt.get(flowerId);
      }
    }
    if (linkedFlower && Number(linkedFlower.id) > 0) {
      // A reapproval republishes the existing formal record without overwriting operator edits.
      db.prepare("UPDATE flowers SET deleted_at = '', submission_id = ?, updated_at = ?, version = version + 1 WHERE id = ?").run(submission.id, now, flowerId);
    } else {
      const result = insertFlowerStmt.run(basePayload);
      flowerId = Number(result.lastInsertRowid);
    }
    updateSubmissionApprovedFlowerStmt.run(flowerId, submission.id);
    // Existing formal records own their gallery, including deliberate removals.
    if (linkedFlower) return flowerId;
    const submissionImages = getSubmissionImagesStmt.all(submission.id);
    if (submissionImages.length) {
      submissionImages.forEach((image, index) => {
        insertImageStmt.run(
          flowerId,
          image.image_url,
          image.thumbnail_url || "",
          image.marker_url || deriveMarkerIconUrl(image.image_url),
          image.card_url || deriveCardUrl(image.image_url),
          index === 0 ? 1 : 0,
          index,
          now
        );
      });
    } else if (submission.image_url) {
      const hasImages = hasImagesStmt.get(flowerId);
      if (!hasImages) {
        insertImageStmt.run(
          flowerId,
          submission.image_url,
          deriveThumbnailUrl(submission.image_url),
          deriveMarkerIconUrl(submission.image_url),
          deriveCardUrl(submission.image_url),
          1,
          0,
          now
        );
      }
    }
    return flowerId;
  });
  return tx();
}

function softDeleteSubmissionFlower(submissionId) {
  const db = getDb();
  const submission = db.prepare("SELECT approved_flower_id FROM submissions WHERE id = ?").get(submissionId);
  const flowerId = Number(submission && submission.approved_flower_id) || 0;
  const fallback = db.prepare("SELECT id FROM flowers WHERE submission_id = ? ORDER BY id DESC LIMIT 1").get(submissionId);
  if (flowerId) {
    const linked = db.prepare("SELECT submission_id FROM flowers WHERE id = ?").get(flowerId);
    if ((linked && Number(linked.submission_id) !== Number(submissionId)) || (fallback && Number(fallback.id) !== flowerId)) {
      throw badRequest("Conflicting submission link; explicit reconciliation required");
    }
  }
  const targetFlowerId = flowerId || Number(fallback && fallback.id) || 0;
  if (!targetFlowerId) return;
  const now = new Date().toISOString();
  db.prepare("UPDATE flowers SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ?").run(now, now, targetFlowerId);
}

function deleteFlower({ id }) {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM flowers WHERE id = ?").get(id);
  if (!existing) {
    throw notFound("flower not found");
  }
  const deletedAt = new Date().toISOString();
  db.prepare("UPDATE flowers SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ?").run(deletedAt, deletedAt, id);
  return mapFlower(db.prepare("SELECT * FROM flowers WHERE id = ?").get(id));
}

function purgeFlower({ id }) {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM flowers WHERE id = ?").get(id);
  if (!existing) {
    throw notFound("flower not found");
  }
  if (!String(existing.deleted_at || "").trim()) {
    throw badRequest("flower must be soft-deleted before permanent removal");
  }
  const imageRows = db.prepare("SELECT image_url FROM flower_images WHERE flower_id = ?").all(id);
  const imageUrls = Array.from(new Set([
    String(existing.image_url || "").trim(),
    ...imageRows.map((row) => String(row.image_url || "").trim())
  ].filter(Boolean)));
  const tx = db.transaction(() => {
    if (db.prepare("SELECT 1 FROM submissions WHERE approved_flower_id = ? AND coordinate_contract = 2 LIMIT 1").get(id)) {
      throw badRequest("flower still has linked observations");
    }
    db.prepare("UPDATE submissions SET approved_flower_id = NULL, publication_removed_at = ? WHERE approved_flower_id = ? OR id = ?").run(new Date().toISOString(), id, existing.submission_id || -1);
    db.prepare("DELETE FROM flowers WHERE id = ?").run(id);
  });
  tx();
  imageUrls.forEach(cleanupUnreferencedImage);
  return { id, purged: true };
}

module.exports = {
  MAX_FLOWER_IMAGES,
  createFlower,
  deleteFlower,
  purgeFlower,
  listFlowers,
  listFlowersMapLite,
  getFlowerById,
  updateFlower,
  updateFlowerImage,
  addFlowerImage,
  deleteFlowerImage,
  setFlowerThumbnail,
  backfillMarkerIcons,
  insertFlowerFromSubmission,
  softDeleteSubmissionFlower
};
