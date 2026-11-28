// 上传中间件：约束图片类型/体积并提供统一的文件落盘策略。
const fs = require("fs");
const path = require("path");
const multer = require("multer");
const { randomUUID } = require("node:crypto");
const { createUploadBudget, directoryBytes } = require("../services/uploadBudget");
const config = require("../config");

fs.mkdirSync(config.uploadDir, { recursive: true });

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp"
]);

function toUploadError(message, code = "UPLOAD_VALIDATION_FAILED", status = 400) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, config.uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase() || ".bin";
    const base = `${Date.now()}-${randomUUID()}`;
    cb(null, `${base}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: config.maxFileSizeMb * 1024 * 1024,
    files: 6, fields: 20, parts: 26, fieldSize: 8192
  },
  fileFilter(req, file, cb) {
    if (!ALLOWED_IMAGE_TYPES.has(String(file.mimetype || "").toLowerCase())) {
      cb(toUploadError("Only JPEG, PNG, and WEBP are supported", "UNSUPPORTED_FILE_TYPE", 400));
      return;
    }
    cb(null, true);
  }
});

const submissionParser = upload.fields([
  { name: "image", maxCount: 1 },
  { name: "thumbnail", maxCount: 1 },
  { name: "images", maxCount: 3 },
  { name: "thumbnails", maxCount: 3 }
]);

const mb = 1024 * 1024;
const budget = createUploadBudget({
  quotaBytes: config.uploadQuotaMb * mb, minFreeBytes: config.uploadMinFreeMb * mb,
  maxConcurrent: config.uploadMaxConcurrent, usage: () => directoryBytes(config.uploadDir),
  free: () => { const disk = fs.statfsSync(config.uploadDir); return disk.bavail * disk.bsize; }
});

function finish(req) {
  try {
    for (const file of [req.file, ...Object.values(req.files || {}).flat()].filter(Boolean)) {
      if (file.path) {
        try { fs.rmSync(file.path, {force:true}); }
        catch(error) { console.warn("Upload temporary-file cleanup failed:", error.code); }
      }
    }
  } finally { req.releaseUploadBudget?.(); }
}
function bounded(parser, rawCount, imageCount) {
  return (req,res,next) => {
    try { req.releaseUploadBudget = budget.acquire((rawCount * config.maxFileSizeMb + imageCount * 4 * config.maxDerivedImageMb) * mb); }
    catch(error) { return next(error); }
    const timer = setTimeout(() => req.destroy(new Error('Upload deadline exceeded')), config.uploadTimeoutMs);
    timer.unref();
    parser(req,res,error => {
      clearTimeout(timer);
      if(error) {
        try { finish(req); } catch(cleanupError) { return next(cleanupError); }
        return next(error);
      }
      next(); // The route holds the reservation through image processing and commit.
    });
  };
}
module.exports = {
  single: name => bounded(upload.single(name), 1, 1),
  uploadSubmission: bounded(submissionParser, 6, 3),
  uploadObservation: bounded(upload.fields([{ name: "images", maxCount: 3 }]), 3, 3),
  finish,
  ALLOWED_IMAGE_TYPES
};
