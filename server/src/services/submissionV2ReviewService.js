const { getDb } = require("../db");
const { canonicalMediaUrl } = require("./mediaAccessService");
const { normalizeCorrection, point } = require("./submissionV2Service");
const { mapSubmission } = require("../skills/submission/mapperSkill");
const { listSubmissionImageRows } = require("../skills/submission/repositorySkill");

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

const invalid = message => problem(400, "INVALID_INPUT", message);
const conflict = () => problem(409, "VERSION_CONFLICT", "Record changed; reload before reviewing");
const invalidTransition = () => problem(409, "INVALID_TRANSITION", "Action is not allowed in the current state");

function requireRow(db, table, id) {
  if (!Number.isSafeInteger(id) || id < 1) throw invalid("Invalid ID");
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  if (!row) throw problem(404, "NOT_FOUND", "Record not found");
  return row;
}

function requireVersion(row, version) {
  if (!Number.isSafeInteger(version) || version < 0) throw invalid("A valid version is required");
  if (row.version !== version) throw conflict();
}

function visibleFlower(db, id, version) {
  const row = requireRow(db, "flowers", id);
  requireVersion(row, version);
  if (row.deleted_at || row.removed_at) throw invalidTransition();
  return row;
}

function distanceMeters(a, b) {
  if (!a || !b || [a.lng, a.lat, b.lng, b.lat].some(value => !Number.isFinite(value))) return null;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const haversine = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(12742000 * Math.asin(Math.sqrt(Math.min(1, haversine))));
}

function subjectOf(row) {
  if (row.coordinate_contract !== 2 || !Number.isFinite(row.subject_lng) || !Number.isFinite(row.subject_lat)) return null;
  return { lng: row.subject_lng, lat: row.subject_lat };
}

function detail(db, row, includeCandidates = false, preloaded = null) {
  const item = mapSubmission({
    ...row,
    __images: preloaded?.imagesBySubmission?.get(row.id) ?? listSubmissionImageRows(db, row.id)
  });
  const targetObservation = row.target_submission_id
    ? preloaded?.targetsById?.get(row.target_submission_id)
      ?? db.prepare("SELECT version,approved_flower_id FROM submissions WHERE id = ?").get(row.target_submission_id)
    : null;
  const flowerId = row.approved_flower_id ?? row.target_flower_id ?? targetObservation?.approved_flower_id;
  const flower = preloaded?.flowersById
    ? (flowerId == null ? null : preloaded.flowersById.get(flowerId) ?? null)
    : db.prepare("SELECT * FROM flowers WHERE id = ?").get(flowerId);
  const subject = subjectOf(row);
  const position = subject ?? (flower && { lng: flower.lng, lat: flower.lat });
  const trust = !Number.isFinite(row.lng) || !Number.isFinite(row.lat) ? "unknown"
    : ["exif", "geolocation"].includes(row.location_source) ? "reported"
      : row.coordinate_contract === 2 && ["manual-map", "manual-adjust"].includes(row.location_source) ? "confirmed" : "unknown";
  const result = {
    ...item, kind: row.kind, status: row.review_status, bloomStatus: item.status, flowerType: item.type || null,
    version: row.version, legacy: row.coordinate_contract !== 2,
    subject, vantage: trust === "unknown" ? null : { lng: row.lng, lat: row.lat }, vantageTrust: trust,
    observationDate: row.observation_date, observationDateSource: row.observation_date_source,
    metaFlags: JSON.parse(row.meta_flags_json || "[]"), source: row.source, featured: Boolean(row.is_featured),
    targetFlowerId: row.target_flower_id, targetSubmissionId: row.target_submission_id,
    proposedChanges: row.proposed_changes_json ? JSON.parse(row.proposed_changes_json) : null,
    deletedBy: row.deleted_by, originSubmissionId: flower?.submission_id ?? null,
    coverImageId: flower?.cover_image_id ?? null,
    targetVersion: targetObservation?.version ?? flower?.version ?? null, targetFlowerVersion: flower?.version ?? null
  };
  if (includeCandidates) {
    result.nearbyFlowers = db.prepare("SELECT id,name,type,lng,lat,version FROM flowers WHERE coalesce(deleted_at,'')='' AND coalesce(removed_at,'')=''").all()
      .map(candidate => ({
        id: candidate.id, name: candidate.name, flowerType: candidate.type, version: candidate.version,
        lng: candidate.lng, lat: candidate.lat, distanceMeters: distanceMeters(position, candidate)
      }))
      .filter(candidate => candidate.distanceMeters !== null && candidate.distanceMeters <= 140)
      .sort((a, b) => a.distanceMeters - b.distanceMeters || a.id - b.id).slice(0, 25);
    result.duplicateCandidates = db.prepare("SELECT id,name,type,subject_lng,subject_lat,coordinate_contract FROM submissions WHERE id <> ? AND kind='observation' AND review_status IN ('pending','approved')").all(row.id)
      .map(candidate => {
        const distance = distanceMeters(position, subjectOf(candidate));
        const reasonCodes = [];
        if (row.name && row.name.trim().toLowerCase() === candidate.name?.trim().toLowerCase()) reasonCodes.push("same-name");
        if (distance !== null && distance <= 90 && row.type && row.type === candidate.type) reasonCodes.push("same-type-nearby");
        if (distance !== null && distance <= 28) reasonCodes.push("nearby");
        return { submissionId: candidate.id, reasonCodes, distanceMeters: distance };
      }).filter(candidate => candidate.reasonCodes.length).slice(0, 25);
  }
  return result;
}

function getSubmission(id) {
  const db = getDb();
  return detail(db, requireRow(db, "submissions", id), true);
}

function listSubmissions({ status, kind, cursor, limit }) {
  if (status && !["pending", "approved", "rejected", "deleted"].includes(status)) throw invalid("Invalid status");
  if (kind && !["observation", "correction", "removal"].includes(kind)) throw invalid("Invalid kind");
  const size = limit === undefined ? 20 : Number(limit);
  if (!Number.isSafeInteger(size) || size < 1 || size > 50) throw invalid("Invalid limit");
  let after = null;
  if (cursor) {
    try { after = JSON.parse(Buffer.from(cursor, "base64url").toString()); }
    catch { throw invalid("Invalid cursor"); }
    if (!Array.isArray(after) || after.length !== 3 || ![0, 1].includes(after[0])
      || typeof after[1] !== "string" || !Number.isSafeInteger(after[2])) throw invalid("Invalid cursor");
  }
  const db = getDb();
  const rows = db.prepare(`
    WITH ranked AS (SELECT *, CASE kind WHEN 'observation' THEN 1 ELSE 0 END AS priority
      FROM submissions WHERE (? IS NULL OR review_status = ?) AND (? IS NULL OR kind = ?))
    SELECT * FROM ranked WHERE (? = 0 OR (priority, created_at, id) > (?, ?, ?))
    ORDER BY priority, created_at, id LIMIT ?
  `).all(status || null, status || null, kind || null, kind || null, Number(Boolean(after)),
    after?.[0] ?? 0, after?.[1] ?? "", after?.[2] ?? 0, size + 1);
  const page = rows.slice(0, size);
  const last = page.at(-1);
  return {
    items: batchDetailRows(db, page),
    nextCursor: rows.length > size ? Buffer.from(JSON.stringify([last.priority, last.created_at, last.id])).toString("base64url") : null
  };
}

// 列表页批量预取：图片、目标观测、花点各一次查询，避免逐行 N+1。
function batchDetailRows(db, rows) {
  if (!rows.length) return [];
  const submissionIds = rows.map(row => row.id);
  const targetIds = [...new Set(rows.map(row => row.target_submission_id).filter(id => Number.isSafeInteger(id)))];
  const imagesBySubmission = new Map();
  const imageRows = db.prepare(
    `SELECT * FROM submission_images WHERE submission_id IN (${submissionIds.map(() => "?").join(",")})
     ORDER BY is_primary DESC, sort_order ASC, id ASC`
  ).all(...submissionIds);
  for (const image of imageRows) {
    if (!imagesBySubmission.has(image.submission_id)) imagesBySubmission.set(image.submission_id, []);
    imagesBySubmission.get(image.submission_id).push(image);
  }
  const targetsById = new Map();
  if (targetIds.length) {
    const targetRows = db.prepare(
      `SELECT id, version, approved_flower_id FROM submissions WHERE id IN (${targetIds.map(() => "?").join(",")})`
    ).all(...targetIds);
    for (const target of targetRows) targetsById.set(target.id, target);
  }
  const flowerIds = [...new Set(rows.map(row => {
    const target = row.target_submission_id ? targetsById.get(row.target_submission_id) : null;
    return row.approved_flower_id ?? row.target_flower_id ?? target?.approved_flower_id ?? null;
  }).filter(id => Number.isSafeInteger(id)))];
  const flowersById = new Map();
  if (flowerIds.length) {
    const flowerRows = db.prepare(
      `SELECT * FROM flowers WHERE id IN (${flowerIds.map(() => "?").join(",")})`
    ).all(...flowerIds);
    for (const flower of flowerRows) flowersById.set(flower.id, flower);
  }
  const preloaded = { imagesBySubmission, targetsById, flowersById };
  return rows.map(row => detail(db, row, false, preloaded));
}

function writeEvent(db, row, status, input, actor, now, changes) {
  db.prepare(`INSERT INTO review_events
    (target_type,target_id,action,from_status,to_status,actor,actor_type,reason_code,note,changes_json,version,created_at)
    VALUES ('submission',?,?,?,?,?,'admin',?,?,?,?,?)`)
    .run(row.id, input.action, row.review_status, status, actor, input.reasonCode ?? null,
      input.note ?? null, changes ? JSON.stringify(changes) : null, row.version + 1, now);
}

function createFlower(db, row, subject, now) {
  if (!subject || !Number.isFinite(subject.lng) || !Number.isFinite(subject.lat)
    || Math.abs(subject.lng) > 180 || Math.abs(subject.lat) > 90) throw invalid("A confirmed plant location is required");
  // Public observation media remains linked to the observation so its withdrawal can revoke access.
  return Number(db.prepare(`INSERT INTO flowers
    (name,type,custom_type,status,location_text,note,lng,lat,months_json,flower_tags_json,location_source,
      source_kind,submission_id,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,'review-confirmed','submission-approved',?,?,?)`)
    .run(row.name || row.type || "待确认花种", row.type || "other", row.custom_type, row.status,
      row.location_text, row.note, subject.lng, subject.lat, row.months_json, row.flower_tags_json, row.id, now, now).lastInsertRowid);
}

function flowerFields(db, proposal) {
  const mapping = {
    name: "name", flowerType: "type", months: "months_json", locationText: "location_text",
    note: "note", bloomStatus: "status"
  };
  const fields = {};
  for (const [key, column] of Object.entries(mapping)) {
    if (Object.hasOwn(proposal, key)) {
      fields[column] = key === "months" ? JSON.stringify(proposal[key]) : proposal[key] ?? "";
    }
  }
  if (proposal.subject) Object.assign(fields, proposal.subject);
  if (fields.type && !db.prepare("SELECT id FROM flower_types WHERE type_key = ? AND is_active = 1").get(fields.type)) {
    throw invalid("Proposed flower type is no longer available");
  }
  return fields;
}

function applyCorrection(db, row, flower, now) {
  const fields = flowerFields(db, JSON.parse(row.proposed_changes_json));
  const columns = Object.keys(fields);
  if (!columns.length) throw invalid("Empty correction");
  db.prepare(`UPDATE flowers SET ${columns.map(column => `${column} = ?`).join(", ")}, version = version + 1,
    updated_at = ? WHERE id = ? AND version = ?`).run(...Object.values(fields), now, flower.id, flower.version);
  return { related: { flowerId: flower.id }, before: Object.fromEntries(columns.map(column => [column, flower[column]])), after: fields };
}

function unlinkOrigin(db, observation, targetVersion, now) {
  if (!observation.approved_flower_id) return;
  const flower = requireRow(db, "flowers", observation.approved_flower_id);
  if (flower.submission_id !== observation.id) return;
  requireVersion(flower, targetVersion);
  db.prepare("UPDATE flowers SET submission_id = NULL, version = version + 1, updated_at = ? WHERE id = ? AND version = ?")
    .run(now, flower.id, flower.version);
}

function reviewSubmission(id, input, actor) {
  if (!input || !["approve", "reject", "delete", "restore", "reopenObservation"].includes(input.action)) throw invalid("Invalid review action");
  for (const key of ["reasonCode", "note"]) {
    if (input[key] != null && (typeof input[key] !== "string" || input[key].length > 2000)) throw invalid(`Invalid ${key}`);
  }
  const db = getDb();
  return db.transaction(() => {
    const row = requireRow(db, "submissions", id);
    if (row.coordinate_contract !== 2) throw invalidTransition();
    requireVersion(row, input.version);
    const now = new Date().toISOString();
    let status;
    let flowerId = row.approved_flower_id;
    let changes;
    let confirmedSubject;
    if (input.action === "approve" && row.review_status === "pending") {
      status = "approved";
      if (row.kind === "observation") {
        if (input.publication === "attach") {
          flowerId = visibleFlower(db, input.flowerId, input.targetVersion).id;
        } else if (input.publication === "create") {
          const previousSubject = subjectOf(row);
          confirmedSubject = input.subject == null ? previousSubject : point(input.subject, "subject");
          flowerId = createFlower(db, row, confirmedSubject, now);
          if (confirmedSubject.lng !== previousSubject?.lng || confirmedSubject.lat !== previousSubject?.lat) {
            changes = { related: { flowerId }, before: { subject: previousSubject }, after: { subject: confirmedSubject } };
          }
        } else {
          throw invalid("Specify create or attach");
        }
      } else if (row.kind === "correction") {
        changes = applyCorrection(db, row, visibleFlower(db, row.target_flower_id, input.targetVersion), now);
      } else if (row.target_submission_id) {
        const observation = requireRow(db, "submissions", row.target_submission_id);
        requireVersion(observation, input.targetVersion);
        if (row.source !== "submitter" || observation.kind !== "observation" || observation.review_status !== "approved") throw invalidTransition();
        unlinkOrigin(db, observation, input.targetFlowerVersion, now);
        db.prepare(`UPDATE submissions SET review_status='deleted', deleted_by='submitter', deleted_at=?, updated_at=?,
          approved_flower_id=NULL, is_featured=0, version=version+1 WHERE id=? AND version=?`)
          .run(now, now, observation.id, observation.version);
        changes = { related: { submissionId: observation.id, flowerId: observation.approved_flower_id }, before: { status: "approved" }, after: { status: "deleted" } };
      } else {
        const flower = visibleFlower(db, row.target_flower_id, input.targetVersion);
        db.prepare("UPDATE flowers SET removed_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?")
          .run(now, now, flower.id, flower.version);
        changes = { related: { flowerId: flower.id }, before: { removedAt: flower.removed_at }, after: { removedAt: now } };
      }
    } else if (input.action === "reject" && row.review_status === "pending") {
      status = "rejected";
    } else if (input.action === "delete" && ["pending", "rejected"].includes(row.review_status)) {
      status = "deleted";
    } else if (input.action === "restore" && (row.review_status === "rejected"
      || (row.review_status === "deleted" && row.deleted_by === "admin"))) {
      status = "pending";
    } else if (input.action === "reopenObservation" && row.kind === "observation" && row.review_status === "approved") {
      unlinkOrigin(db, row, input.targetVersion, now);
      status = "pending";
      flowerId = null;
    } else {
      throw invalidTransition();
    }
    const updated = db.prepare(`UPDATE submissions SET review_status=?, approved_flower_id=?, reviewed_at=?,
      updated_at=?, deleted_at=?, deleted_by=?, subject_lng=?, subject_lat=?, is_featured=0,
      version=version+1 WHERE id=? AND version=?`)
      .run(status, flowerId, now, now, status === "deleted" ? now : "", status === "deleted" ? "admin" : "",
        confirmedSubject?.lng ?? row.subject_lng, confirmedSubject?.lat ?? row.subject_lat, row.id, row.version);
    if (updated.changes !== 1) throw conflict();
    writeEvent(db, row, status, input, actor, now, changes);
    return { id, status, version: row.version + 1, flowerId };
  }).immediate();
}

function editSubmission(id, input, actor) {
  const { version, changes } = input || {};
  if (!changes || typeof changes !== "object" || Array.isArray(changes) || !Object.keys(changes).length) throw invalid("changes is required");
  const db = getDb();
  return db.transaction(() => {
    const row = requireRow(db, "submissions", id);
    if (row.coordinate_contract !== 2) throw invalidTransition();
    requireVersion(row, version);
    let fields;
    if (Object.hasOwn(changes, "featured")) {
      if (Object.keys(changes).length !== 1 || typeof changes.featured !== "boolean") throw invalid("featured must be boolean");
      if (row.kind !== "observation" || row.review_status !== "approved" || !row.approved_flower_id) throw invalidTransition();
      if (changes.featured) {
        if (!Number.isFinite(row.lng) || !Number.isFinite(row.lat)
          || !["exif", "geolocation", "manual-map", "manual-adjust"].includes(row.location_source)
          || !listSubmissionImageRows(db, row.id).length) throw invalid("A known vantage and image are required");
        const count = db.prepare(`SELECT count(*) FROM submissions WHERE approved_flower_id=? AND id<>?
          AND review_status='approved' AND kind='observation' AND is_featured=1`).pluck().get(row.approved_flower_id, row.id);
        if (count >= 5) throw problem(409, "FEATURED_LIMIT", "A flower can have at most five featured observations");
      }
      fields = { is_featured: Number(changes.featured) };
    } else if (!["pending", "rejected"].includes(row.review_status)) {
      throw invalidTransition();
    } else if (row.kind === "correction") {
      if (Object.keys(changes).some(key => key !== "proposedChanges")) throw invalid("Only proposedChanges can be edited");
      const proposal = normalizeCorrection(changes.proposedChanges);
      flowerFields(db, proposal);
      fields = { proposed_changes_json: JSON.stringify(proposal) };
    } else if (row.kind === "removal") {
      if (Object.keys(changes).some(key => key !== "note") || typeof changes.note !== "string"
        || !changes.note.trim() || changes.note.length > 2000) throw invalid("A removal reason is required");
      fields = { note: changes.note.trim() };
    } else {
      const { vantage, observationDate, ...editable } = changes;
      const clearFlowerType = Object.hasOwn(editable, "flowerType") && editable.flowerType === null;
      if (clearFlowerType) delete editable.flowerType;
      fields = Object.keys(editable).length ? flowerFields(db, normalizeCorrection(editable)) : {};
      if (Object.hasOwn(fields, "lng")) {
        fields.subject_lng = fields.lng;
        fields.subject_lat = fields.lat;
        delete fields.lng;
        delete fields.lat;
      }
      if (clearFlowerType) fields.type = "";
      if (vantage !== undefined) {
        Object.assign(fields, point(vantage, "vantage"));
        fields.location_source = "manual-adjust";
      }
      if (observationDate !== undefined) {
        if (typeof observationDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(observationDate)
          || Number.isNaN(Date.parse(observationDate)) || new Date(observationDate).toISOString().slice(0, 10) !== observationDate) {
          throw invalid("Invalid observationDate");
        }
        fields.observation_date = observationDate;
        fields.observation_date_source = "user";
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
        fields.meta_flags_json = JSON.stringify(observationDate > today ? ["FUTURE_OBSERVATION_DATE"] : []);
      }
    }
    const columns = Object.keys(fields);
    if (!columns.length) throw invalid("No editable changes");
    const now = new Date().toISOString();
    const updated = db.prepare(`UPDATE submissions SET ${columns.map(column => `${column}=?`).join(", ")},
      version=version+1, updated_at=? WHERE id=? AND version=?`).run(...Object.values(fields), now, id, version);
    if (updated.changes !== 1) throw conflict();
    writeEvent(db, row, row.review_status, { action: "edit" }, actor, now, {
      before: Object.fromEntries(columns.map(column => [column, row[column]])), after: fields
    });
    return detail(db, requireRow(db, "submissions", id), true);
  }).immediate();
}

function editFlower(id, input, actor) {
  const { version, changes } = input || {};
  if (!changes || typeof changes !== "object" || Array.isArray(changes) || !Object.keys(changes).length) throw invalid("changes is required");
  const db = getDb();
  return db.transaction(() => {
    const row = requireRow(db, "flowers", id);
    requireVersion(row, version);
    if (row.deleted_at) throw invalidTransition();
    const { coverImageId, removed, ...editable } = changes;
    const fields = Object.keys(editable).length ? flowerFields(db, normalizeCorrection(editable)) : {};
    if (coverImageId !== undefined) {
      if (coverImageId !== null && (!Number.isSafeInteger(coverImageId) || !db.prepare("SELECT 1 FROM flower_images WHERE id=? AND flower_id=?").get(coverImageId, id))) throw invalid("Invalid coverImageId");
      fields.cover_image_id = coverImageId;
    }
    const now = new Date().toISOString();
    if (removed !== undefined) {
      if (typeof removed !== "boolean") throw invalid("removed must be boolean");
      fields.removed_at = removed ? now : "";
    }
    const columns = Object.keys(fields);
    if (!columns.length) throw invalid("No editable changes");
    const updated = db.prepare(`UPDATE flowers SET ${columns.map(column => `${column}=?`).join(", ")},
      version=version+1, updated_at=? WHERE id=? AND version=?`).run(...Object.values(fields), now, id, version);
    if (updated.changes !== 1) throw conflict();
    db.prepare(`INSERT INTO review_events (target_type,target_id,action,actor,actor_type,changes_json,version,created_at)
      VALUES ('flower',?,'edit',?,'admin',?,?,?)`).run(id, actor, JSON.stringify({
      before: Object.fromEntries(columns.map(column => [column, row[column]])), after: fields
    }), version + 1, now);
    const flower = requireRow(db, "flowers", id);
    return { id, version: flower.version, name: flower.name, flowerType: flower.type, bloomStatus: flower.status,
      subject: { lng: flower.lng, lat: flower.lat }, months: JSON.parse(flower.months_json || "[]"),
      locationText: flower.location_text, note: flower.note, removedAt: flower.removed_at, coverImageId: flower.cover_image_id };
  }).immediate();
}

function listReviewEvents({ targetType, targetId, actor, cursor, limit }) {
  if (targetType && !["submission", "flower"].includes(targetType)) throw invalid("Invalid targetType");
  const id = targetId === undefined ? null : Number(targetId);
  const after = cursor === undefined ? null : Number(cursor);
  const size = limit === undefined ? 20 : Number(limit);
  if ([id, after].some(value => value !== null && (!Number.isSafeInteger(value) || value < 1))
    || !Number.isSafeInteger(size) || size < 1 || size > 50) throw invalid("Invalid event filter");
  const rows = getDb().prepare(`SELECT * FROM review_events WHERE (? IS NULL OR target_type=?)
    AND (? IS NULL OR target_id=?) AND (? IS NULL OR actor=?) AND (? IS NULL OR id<?) ORDER BY id DESC LIMIT ?`)
    .all(targetType || null, targetType || null, id, id, actor || null, actor || null, after, after, size + 1);
  const page = rows.slice(0, size);
  return {
    items: page.map(row => ({
      id: row.id, targetType: row.target_type, targetId: row.target_id, action: row.action,
      fromStatus: row.from_status, toStatus: row.to_status, actor: row.actor, actorType: row.actor_type,
      reasonCode: row.reason_code, note: row.note, version: row.version, createdAt: row.created_at,
      changes: row.changes_json ? JSON.parse(row.changes_json) : null,
      aiSuggestion: row.ai_suggestion_json ? JSON.parse(row.ai_suggestion_json) : null
    })),
    nextCursor: rows.length > size ? String(page.at(-1).id) : null
  };
}

function blockSubmissionImage(id, imageId, input, actor) {
  if (!Number.isSafeInteger(imageId) || imageId < 1 || typeof input?.reasonCode !== "string"
    || !input.reasonCode.trim() || input.reasonCode.length > 100) throw invalid("Image and reasonCode are required");
  const db = getDb();
  return db.transaction(() => {
    const submission = requireRow(db, "submissions", id);
    requireVersion(submission, input.version);
    const image = db.prepare("SELECT image_url FROM submission_images WHERE id=? AND submission_id=?").get(imageId, id);
    if (!image) throw problem(404, "NOT_FOUND", "Image not found");
    const url = canonicalMediaUrl(image.image_url);
    const now = new Date().toISOString();
    const result = db.prepare("INSERT INTO blocked_media_assets(asset_url,blocked_at) VALUES (?,?) ON CONFLICT(asset_url) DO NOTHING")
      .run(url, now);
    if (result.changes) {
      db.prepare("UPDATE submissions SET version=version+1, updated_at=? WHERE id=? AND version=?")
        .run(now, id, submission.version);
      writeEvent(db, submission, submission.review_status, { action: "blockMedia", reasonCode: input.reasonCode },
        actor, now, { before: { blocked: false }, after: { blocked: true }, related: { imageId } });
    }
    return { id, imageId, blocked: true, version: submission.version + result.changes };
  }).immediate();
}

module.exports = { blockSubmissionImage, editFlower, editSubmission, getSubmission, listReviewEvents, listSubmissions, reviewSubmission };
