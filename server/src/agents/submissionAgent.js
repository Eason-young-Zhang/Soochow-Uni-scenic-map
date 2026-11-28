const { getDb } = require("../db");
const { cleanupProcessedImage, processUploadedImage } = require("../services/imageService");
const { insertFlowerFromSubmission, softDeleteSubmissionFlower } = require("../services/flowerService");
const { mapSubmission, mapSubmissionLite } = require("../skills/submission/mapperSkill");
const {
  getSubmissionRowById,
  insertSubmissionWithImages,
  listSubmissionImageRows,
  listSubmissionRows,
  updateSubmissionApprovedFlower,
  updateSubmissionReviewRow,
  updateSubmissionRow
} = require("../skills/submission/repositorySkill");
const {
  normalizeCreateSubmissionInput,
  normalizeReviewStatus,
  normalizeUpdateSubmissionInput
} = require("../skills/submission/validationSkill");
const { badRequest, notFound } = require("../skills/submission/errorSkill");

const MAX_SUBMISSION_IMAGES = 3;

function requireSubmissionRow(db, id) {
  const row = getSubmissionRowById(db, id);
  if (!row) {
    throw notFound("submission not found");
  }
  row.__images = listSubmissionImageRows(db, row.id);
  return row;
}

function listSubmissions({ reviewStatus }) {
  const db = getDb();
  const rows = listSubmissionRows(db, { reviewStatus });
  rows.forEach((row) => {
    row.__images = listSubmissionImageRows(db, row.id);
  });
  return rows.map(mapSubmission);
}

function listSubmissionsLite({ reviewStatus }) {
  const db = getDb();
  const rows = listSubmissionRows(db, { reviewStatus });
  rows.forEach((row) => {
    row.__images = listSubmissionImageRows(db, row.id);
  });
  return rows.map(mapSubmissionLite);
}

function getSubmissionById({ id }) {
  return mapSubmission(requireSubmissionRow(getDb(), id));
}

async function createSubmission({ file, thumbnailFile, body }) {
  const db = getDb();
  const normalized = normalizeCreateSubmissionInput(body);
  const files = normalizeUploadFiles(file);
  const thumbnailFiles = normalizeUploadFiles(thumbnailFile);
  const processedImages = await processSubmissionImages(files, thumbnailFiles);
  const coverImage = processedImages[0] || {
    imageUrl: "",
    thumbnailUrl: "",
    markerUrl: "",
    cardUrl: "",
    imageOriginalName: ""
  };
  const now = new Date().toISOString();
  processedImages.forEach((image) => {
    image.createdAt = now;
  });

  try {
    const row = insertSubmissionWithImages(db, {
      ...normalized,
      image_url: coverImage.imageUrl,
      image_original_name: coverImage.imageOriginalName,
      review_status: "pending",
      approved_flower_id: null,
      created_at: now,
      reviewed_at: ""
    }, processedImages);
    return mapSubmission(row);
  } catch (error) {
    console.error("createSubmission failed:", {
      code: error.code || "INTERNAL_ERROR",
      message: error.message,
      imageCount: processedImages.length,
      hasFile: Boolean(files.length),
      hasThumbnail: Boolean(thumbnailFiles.length),
      originalName: files[0] && files[0].originalname ? files[0].originalname : ""
    });
    cleanupSubmissionImages(processedImages);
    throw error;
  }
}

function normalizeUploadFiles(value) {
  if (Array.isArray(value)) {
    return value.filter(Boolean).slice(0, MAX_SUBMISSION_IMAGES);
  }
  return value ? [value] : [];
}

async function processSubmissionImages(files, thumbnailFiles) {
  const sourceFiles = normalizeUploadFiles(files);
  const sourceThumbnails = normalizeUploadFiles(thumbnailFiles);
  const processed = [];
  try {
    for (const [index, imageFile] of sourceFiles.entries()) {
      processed.push(await processUploadedImage(imageFile, sourceThumbnails[index] || null));
    }
    if (!processed.length) {
      processed.push(await processUploadedImage(null, null));
    }
    return processed.filter((image) => image && image.imageUrl);
  } catch (error) {
    cleanupSubmissionImages(processed);
    throw error;
  }
}

function cleanupSubmissionImages(images) {
  (Array.isArray(images) ? images : []).forEach((image) => {
    cleanupProcessedImage(image && image.imageUrl);
  });
}

function updateSubmission({ id, body }) {
  const db = getDb();
  const existing = requireSubmissionRow(db, id);
  if (existing.coordinate_contract === 2) throw badRequest("Use the v2 API for this submission");
  if (!["pending", "rejected"].includes(existing.review_status)) throw badRequest("Archived submission content is readonly");
  const normalized = normalizeUpdateSubmissionInput(body, existing);
  updateSubmissionRow(db, id, normalized);
  return mapSubmission(requireSubmissionRow(db, id));
}

function reviewSubmission({ id, reviewStatus }) {
  const db = getDb();
  const existing = requireSubmissionRow(db, id);
  if (existing.coordinate_contract === 2) throw badRequest("Use the v2 API for this submission");
  const nextStatus = normalizeReviewStatus(reviewStatus);
  if (nextStatus === "approved" && existing.publication_removed_at) throw badRequest("Linked flower was permanently removed; create a new submission to publish again");
  if (existing.review_status === nextStatus) return mapSubmission(existing);
  if (existing.review_status === "deleted" && nextStatus !== "pending") throw badRequest("Restore deleted submission to pending before review");
  return db.transaction(() => {
    const reviewedAt = new Date().toISOString();

    const updated = updateSubmissionReviewRow(db, id, {
      reviewStatus: nextStatus,
      reviewedAt,
      deletedAt: nextStatus === "deleted" ? reviewedAt : ""
    });

    if (nextStatus === "approved") {
      const flowerId = insertFlowerFromSubmission(updated);
      if (Number(updated.approved_flower_id) !== Number(flowerId)) {
        updateSubmissionApprovedFlower(db, id, flowerId);
      }
    }

    if (nextStatus === "rejected" || nextStatus === "deleted" || nextStatus === "pending") {
      softDeleteSubmissionFlower(id);
    }

    return mapSubmission(requireSubmissionRow(db, id));
  })();
}

module.exports = {
  processSubmissionImages,
  cleanupSubmissionImages,
  createSubmission,
  getSubmissionById,
  listSubmissions,
  listSubmissionsLite,
  reviewSubmission,
  updateSubmission
};
