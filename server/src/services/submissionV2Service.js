const { createHash, timingSafeEqual } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const { getDb } = require("../db");
const { processSubmissionImages, cleanupSubmissionImages } = require("../agents/submissionAgent");
const { insertSubmissionRow, insertSubmissionImageRows } = require("../skills/submission/repositorySkill");

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function invalid(message) {
  return problem(400, "INVALID_INPUT", message);
}

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

function owns(row, token) {
  return Boolean(row?.receipt_token_hash && typeof token === "string" && /^[0-9a-f]{32}$/.test(token)
    && timingSafeEqual(Buffer.from(row.receipt_token_hash, "hex"), Buffer.from(hash(token), "hex")));
}

function point(value, field) {
  if (!value || !Number.isFinite(value.lng) || !Number.isFinite(value.lat)
    || Math.abs(value.lng) > 180 || Math.abs(value.lat) > 90) throw invalid(`Invalid ${field}`);
  return { lng: value.lng, lat: value.lat };
}

function optionalText(value, field, limit = 500) {
  if (value == null) return "";
  if (typeof value !== "string" || value.length > limit) throw invalid(`Invalid ${field}`);
  return value.trim();
}

function normalizeObservation(payload) {
  const allowed = new Set(["kind", "clientRequestId", "receiptToken", "consentVersion",
    "name", "locationText", "note", "flowerType", "customType", "bloomStatus", "months",
    "flowerTags", "vantage", "vantageSource", "subject", "observationDate",
    "observationDateSource", "targetFlowerId"]);
  if (Object.keys(payload).some(key => !allowed.has(key))) throw invalid("Unknown observation field");
  if (!Array.isArray(payload.months) || !payload.months.length
    || payload.months.some(month => !Number.isInteger(month) || month < 1 || month > 12)) throw invalid("Invalid months");
  if (!["exif", "geolocation", "manual-map", "manual-adjust", "map-center"].includes(payload.vantageSource)) {
    throw invalid("Invalid vantageSource");
  }
  const targetFlowerId = payload.targetFlowerId ?? null;
  if (targetFlowerId !== null && (!Number.isSafeInteger(targetFlowerId) || targetFlowerId < 1)) throw invalid("Invalid targetFlowerId");
  const observationDate = optionalText(payload.observationDate, "observationDate", 10);
  const observationDateSource = payload.observationDateSource ?? (observationDate ? "user" : "submitted");
  if (!["exif", "user", "submitted"].includes(observationDateSource)) throw invalid("Invalid observationDateSource");
  if (payload.flowerTags != null && (!Array.isArray(payload.flowerTags) || payload.flowerTags.length > 20)) throw invalid("Invalid flowerTags");
  return {
    consentVersion: optionalText(payload.consentVersion, "consentVersion", 100),
    name: optionalText(payload.name, "name", 100),
    locationText: optionalText(payload.locationText, "locationText"),
    note: optionalText(payload.note, "note", 2000),
    flowerType: optionalText(payload.flowerType, "flowerType", 100),
    customType: optionalText(payload.customType, "customType", 100),
    bloomStatus: optionalText(payload.bloomStatus, "bloomStatus", 100),
    months: [...new Set(payload.months)].sort((a, b) => a - b),
    flowerTags: (payload.flowerTags || []).map(tag => optionalText(tag, "flowerTag", 100)),
    vantage: point(payload.vantage, "vantage"),
    vantageSource: payload.vantageSource,
    subject: payload.subject == null && targetFlowerId !== null ? null : point(payload.subject, "subject"),
    observationDate, observationDateSource, targetFlowerId
  };
}

function receipt(row) {
  return { id: row.id, kind: row.kind, status: row.review_status, version: row.version, createdAt: row.created_at };
}

function createResponse(row, created) {
  return { id: row.id, status: row.review_status, createdAt: row.created_at, created,
    metaFlags: JSON.parse(row.meta_flags_json || "[]") };
}

function submissionCredentials(payload) {
  const { clientRequestId, receiptToken } = payload || {};
  if (typeof clientRequestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientRequestId)
    || typeof receiptToken !== "string" || !/^[0-9a-f]{32}$/.test(receiptToken)) throw invalid("Invalid submission credentials");
  return { clientRequestId: clientRequestId.toLowerCase(), receiptToken };
}

async function createObservation(payload, files) {
  if (payload?.kind !== "observation") throw invalid("Unsupported submission kind");
  const { clientRequestId, receiptToken } = submissionCredentials(payload);
  if (!files.length || files.length > 3) throw problem(400, "IMAGE_COUNT_INVALID", "Upload 1 to 3 images");
  if (files.some(file => file.size > 10 * 1024 * 1024)) throw problem(413, "UPLOAD_TOO_LARGE", "Image exceeds 10 MiB");
  const normalized = normalizeObservation(payload);
  if (!normalized.consentVersion) throw invalid("consentVersion is required");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(normalized.consentVersion)) throw invalid("Invalid consentVersion");
  const imageHashes = [];
  for (const file of files) imageHashes.push(hash(await readFile(file.path)));
  const requestFingerprint = hash(JSON.stringify({ kind: "observation", ...normalized, imageHashes }));
  const db = getDb();
  const findExisting = () => db.prepare("SELECT * FROM submissions WHERE client_request_id = ?").get(clientRequestId);

  const existing = findExisting();
  if (existing) return replay(existing, receiptToken, requestFingerprint);

  const processedImages = await processSubmissionImages(files, []);
  let stored = false;
  try {
    const result = db.transaction(() => {
      const concurrent = findExisting();
      if (concurrent) return replay(concurrent, receiptToken, requestFingerprint);
      const { vantage, subject, targetFlowerId, flowerType } = normalized;
      if (targetFlowerId && !db.prepare("SELECT id FROM flowers WHERE id = ? AND coalesce(deleted_at, '') = '' AND coalesce(removed_at, '') = ''").get(targetFlowerId)) {
        throw invalid("Target flower is unavailable");
      }
      if (flowerType && !db.prepare("SELECT id FROM flower_types WHERE type_key = ? AND is_active = 1").get(flowerType)) throw invalid("Unknown flowerType");
      const receiptHash = hash(receiptToken);
      if (db.prepare("SELECT id FROM submissions WHERE receipt_token_hash = ?").get(receiptHash)) {
        throw problem(409, "IDEMPOTENCY_CONFLICT", "Receipt already belongs to another submission");
      }
      const now = new Date().toISOString();
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
      const date = normalized.observationDate;
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date))
        && new Date(date).toISOString().slice(0, 10) === date;
      const metaFlags = date && !validDate ? ["INVALID_OBSERVATION_DATE"] : validDate && date > today ? ["FUTURE_OBSERVATION_DATE"] : [];
      const row = insertSubmissionRow(db, {
        name: normalized.name, type: flowerType, custom_type: normalized.customType, status: normalized.bloomStatus,
        period: "", location_text: normalized.locationText, note: normalized.note, lng: vantage.lng, lat: vantage.lat,
        months_json: JSON.stringify(normalized.months), flower_tags_json: JSON.stringify(normalized.flowerTags),
        image_url: processedImages[0].imageUrl, image_original_name: processedImages[0].imageOriginalName,
        location_source: normalized.vantageSource, review_status: "pending", approved_flower_id: null,
        created_at: now, reviewed_at: ""
      });
      db.prepare(`UPDATE submissions SET client_request_id = ?, request_fingerprint = ?, receipt_token_hash = ?,
        consent_at = ?, consent_version = ?, subject_lng = ?, subject_lat = ?, target_flower_id = ?,
        observation_date = ?, observation_date_source = ?, meta_flags_json = ?, updated_at = ?, coordinate_contract = 2
        WHERE id = ?`).run(clientRequestId, requestFingerprint, receiptHash, now, normalized.consentVersion,
        subject?.lng ?? null, subject?.lat ?? null, targetFlowerId, validDate ? date : today,
        validDate ? normalized.observationDateSource : "submitted", JSON.stringify(metaFlags), now, row.id);
      insertSubmissionImageRows(db, row.id, processedImages.map(image => ({ ...image, createdAt: now })));
      return createResponse(db.prepare("SELECT * FROM submissions WHERE id = ?").get(row.id), true);
    }).immediate();
    stored = result.created;
    return result;
  } finally {
    if (!stored) cleanupSubmissionImages(processedImages);
  }
}

function replay(row, receiptToken, requestFingerprint) {
  if (!owns(row, receiptToken)) throw problem(404, "NOT_FOUND", "Submission not found");
  if (row.request_fingerprint !== requestFingerprint) throw problem(409, "IDEMPOTENCY_CONFLICT", "Request content changed");
  return createResponse(row, false);
}

function normalizeCorrection(changes) {
  if (!changes || typeof changes !== "object" || Array.isArray(changes) || !Object.keys(changes).length) {
    throw invalid("proposedChanges is required");
  }
  const fields = ["name", "flowerType", "months", "locationText", "note", "subject", "bloomStatus"];
  if (Object.keys(changes).some(key => !fields.includes(key))) throw invalid("Unknown correction field");
  const result = {};
  for (const field of fields) {
    if (!Object.hasOwn(changes, field)) continue;
    const value = changes[field];
    if (field === "subject") {
      result[field] = point(value, field);
    } else if (field === "months") {
      if (!Array.isArray(value) || !value.length
        || value.some(month => !Number.isInteger(month) || month < 1 || month > 12)) throw invalid("Invalid months");
      result[field] = [...new Set(value)].sort((a, b) => a - b);
    } else if (["name", "locationText", "note"].includes(field)) {
      result[field] = value === null ? null : optionalText(value, field, field === "note" ? 2000 : 500);
    } else {
      result[field] = optionalText(value, field, 100);
      if (!result[field]) throw invalid(`Invalid ${field}`);
    }
  }
  return result;
}

function normalizeReport(payload) {
  const common = ["kind", "clientRequestId", "receiptToken", "consentVersion", "targetFlowerId"];
  const { kind } = payload;
  const fields = kind === "correction" ? [...common, "proposedChanges"] : [...common, "targetSubmissionId", "note"];
  if (Object.keys(payload).some(key => !fields.includes(key))) throw invalid("Unknown report field");
  const consentVersion = optionalText(payload.consentVersion, "consentVersion", 100);
  if (!consentVersion) throw invalid("consentVersion is required");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(consentVersion)) throw invalid("Invalid consentVersion");
  const targetFlowerId = payload.targetFlowerId ?? null;
  const targetSubmissionId = payload.targetSubmissionId ?? null;
  const targets = [targetFlowerId, targetSubmissionId].filter(id => id !== null);
  if (targets.length !== 1 || targets.some(id => !Number.isSafeInteger(id) || id < 1)) throw invalid("One valid report target is required");
  const note = kind === "removal" ? optionalText(payload.note, "note", 2000) : "";
  if (kind === "removal" && !note) throw invalid("A removal reason is required");
  return {
    kind, consentVersion, targetFlowerId, targetSubmissionId, note,
    proposedChanges: kind === "correction" ? normalizeCorrection(payload.proposedChanges) : null
  };
}

function createReport(payload, files, targetToken, reserveReport) {
  if (!["correction", "removal"].includes(payload?.kind)) throw invalid("Unsupported submission kind");
  if (files.length) throw problem(400, "IMAGE_COUNT_INVALID", "Reports do not accept images");
  const { clientRequestId, receiptToken } = submissionCredentials(payload);
  const report = normalizeReport(payload);
  const requestFingerprint = hash(JSON.stringify(report));
  const db = getDb();

  return db.transaction(() => {
    // Check the original observation credential even on retries.
    const targetObservation = report.targetSubmissionId === null ? null : requireOwned(db, report.targetSubmissionId, targetToken);
    const existing = db.prepare("SELECT * FROM submissions WHERE client_request_id = ?").get(clientRequestId);
    if (existing) return replay(existing, receiptToken, requestFingerprint);
    if (targetObservation && (targetObservation.kind !== "observation" || targetObservation.review_status !== "approved")) {
      throw problem(409, "INVALID_TRANSITION", "Target observation is not approved");
    }
    if (report.targetFlowerId && !db.prepare("SELECT id FROM flowers WHERE id = ? AND coalesce(deleted_at, '') = '' AND coalesce(removed_at, '') = ''").get(report.targetFlowerId)) {
      throw problem(404, "NOT_FOUND", "Target flower is not available");
    }
    const flowerType = report.proposedChanges?.flowerType;
    if (flowerType && !db.prepare("SELECT id FROM flower_types WHERE type_key = ? AND is_active = 1").get(flowerType)) throw invalid("Unknown flowerType");
    const receiptHash = hash(receiptToken);
    if (db.prepare("SELECT id FROM submissions WHERE receipt_token_hash = ?").get(receiptHash)) {
      throw problem(409, "IDEMPOTENCY_CONFLICT", "Receipt already belongs to another submission");
    }
    reserveReport(report.targetFlowerId ? `flower:${report.targetFlowerId}` : `submission:${report.targetSubmissionId}`);
    const now = new Date().toISOString();
    const result = db.prepare(`
      INSERT INTO submissions (name, type, months_json, kind, note, target_flower_id, target_submission_id,
        proposed_changes_json, source, coordinate_contract, client_request_id, request_fingerprint,
        receipt_token_hash, consent_at, consent_version, created_at, updated_at)
      VALUES ('', '', '[]', ?, ?, ?, ?, ?, ?, 2, ?, ?, ?, ?, ?, ?, ?)
    `).run(report.kind, report.note, report.targetFlowerId, report.targetSubmissionId,
      report.proposedChanges && JSON.stringify(report.proposedChanges), targetObservation ? "submitter" : "public",
      clientRequestId, requestFingerprint, receiptHash, now, report.consentVersion, now, now);
    return createResponse(db.prepare("SELECT * FROM submissions WHERE id = ?").get(result.lastInsertRowid), true);
  }).immediate();
}

function requireOwned(db, id, token) {
  const row = db.prepare("SELECT * FROM submissions WHERE id = ?").get(id);
  if (!owns(row, token)) throw problem(404, "NOT_FOUND", "Submission not found");
  return row;
}

function getReceipt(id, token) {
  return receipt(requireOwned(getDb(), id, token));
}

function withdrawObservation(id, token, version) {
  if (!Number.isSafeInteger(version) || version < 0) throw invalid("Invalid version");
  const db = getDb();
  return db.transaction(() => {
    const row = requireOwned(db, id, token);
    if (row.version !== version) throw problem(409, "VERSION_CONFLICT", "Submission changed");
    if (row.kind !== "observation" || row.review_status !== "pending" || row.reviewed_at) {
      throw problem(409, "INVALID_TRANSITION", "Submission cannot be withdrawn");
    }
    const now = new Date().toISOString();
    db.prepare(`UPDATE submissions SET review_status = 'deleted', deleted_by = 'submitter',
      deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?`).run(now, now, id, version);
    db.prepare(`INSERT INTO review_events (target_type, target_id, action, from_status, to_status, actor_type, version, created_at)
      VALUES ('submission', ?, 'withdraw', 'pending', 'deleted', 'submitter', ?, ?)`).run(id, version + 1, now);
    return receipt(requireOwned(db, id, token));
  }).immediate();
}

module.exports = { createObservation, createReport, getReceipt, normalizeCorrection, point, withdrawObservation };
