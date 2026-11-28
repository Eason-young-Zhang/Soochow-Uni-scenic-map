const express = require("express");
const config = require("../config");
const upload = require("../middleware/upload");
const { createObservation, createReport, getReceipt, withdrawObservation } = require("../services/submissionV2Service");

function bearer(req) {
  return /^Bearer ([0-9a-f]{32})$/i.exec(req.get("Authorization") || "")?.[1];
}

function createRouter(limitSubmission) {
  const router = express.Router();
  const quotas = new Map();
  const reportDayMs = 24 * 60 * 60 * 1000;
  const reportDailyMax = Number(process.env.SUBMISSION_REPORT_DAILY_MAX || 5);
  if (!Number.isSafeInteger(reportDailyMax) || reportDailyMax < 1) {
    throw new Error("SUBMISSION_REPORT_DAILY_MAX must be a positive integer");
  }
  let reportDeadline = 0;

  function reserveReport(req, target) {
    const now = Date.now();
    if (now >= reportDeadline) {
      quotas.clear();
      reportDeadline = now + reportDayMs;
    }
    const peer = req.ip || req.socket.remoteAddress || "unknown";
    const key = JSON.stringify([peer, target]);
    const count = quotas.get(key) || 0;
    if (count >= reportDailyMax || (!count && quotas.size >= 10000)) {
      throw Object.assign(new Error("Report quota reached"), {
        status: 429, code: "RATE_LIMITED", retryAfter: Math.ceil((reportDeadline - now) / 1000)
      });
    }
    quotas.set(key, count + 1);
  }

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  router.post("/", limitSubmission, upload.uploadObservation, async (req, res, next) => {
    try {
      if (!config.v2PublicWritesEnabled) {
        return res.status(403).json({ error: { code: "V2_PUBLIC_WRITES_DISABLED", message: "Public v2 submissions are disabled during rollout" } });
      }
      let payload;
      try {
        payload = JSON.parse(req.body?.payload);
      } catch {
        return res.status(400).json({ error: { code: "INVALID_INPUT", message: "Invalid multipart payload" } });
      }
      const files = req.files?.images || [];
      const result = payload?.kind === "observation"
        ? await createObservation(payload, files)
        : createReport(payload, files, bearer(req), target => reserveReport(req, target));
      res.status(result.created ? 201 : 200).json(result);
    } catch (error) {
      next(error);
    } finally {
      upload.finish(req);
    }
  });

  router.get("/:id/receipt", (req, res, next) => {
    try { res.json(getReceipt(Number(req.params.id), bearer(req))); }
    catch (error) { next(error); }
  });

  router.post("/:id/withdraw", limitSubmission, (req, res, next) => {
    try { res.json(withdrawObservation(Number(req.params.id), bearer(req), req.body?.version)); }
    catch (error) { next(error); }
  });

  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const known = {
      LIMIT_FILE_SIZE: [413, "UPLOAD_TOO_LARGE"],
      LIMIT_FILE_COUNT: [400, "IMAGE_COUNT_INVALID"],
      LIMIT_UNEXPECTED_FILE: [400, "IMAGE_COUNT_INVALID"],
      UNSUPPORTED_FILE_TYPE: [415, "IMAGE_FORMAT_UNSUPPORTED"],
      INVALID_IMAGE: [415, "IMAGE_FORMAT_UNSUPPORTED"]
    };
    const [status, code] = known[error.code] || [error.status || 500, error.status ? error.code || "INVALID_INPUT" : "INTERNAL_ERROR"];
    if (error.retryAfter) res.set("Retry-After", String(error.retryAfter));
    res.status(status).json({ error: { code, message: status < 500 ? error.message : "Unexpected server error" } });
  });

  return router;
}

module.exports = createRouter;
