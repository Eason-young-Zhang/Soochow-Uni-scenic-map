// 投稿路由：负责投稿创建、查询、编辑与审核流转接口。
const express = require("express");
const upload = require("../middleware/upload");
const {
  createSubmission,
  listSubmissions,
  listSubmissionsLite,
  getSubmissionById,
  updateSubmission,
  reviewSubmission
} = require("../services/submissionService");

const router = express.Router();

router.get("/", (req, res) => {
  const reviewStatus = req.query.reviewStatus || "";
  const view = String(req.query.view || "").trim();
  if (view === "admin-lite") {
    res.json({ items: listSubmissionsLite({ reviewStatus }) });
    return;
  }
  res.json({
    items: listSubmissions({ reviewStatus })
  });
});

router.get("/:id", (req, res, next) => {
  try {
    const item = getSubmissionById({ id: Number(req.params.id) });
    res.json(item);
  } catch (error) {
    next(error);
  }
});

router.post("/", upload.uploadSubmission, async (req, res, next) => {
  try {
    if ((req.files?.image && req.files?.images) || (req.files?.thumbnail && req.files?.thumbnails)) {
      throw Object.assign(new Error('Use either single-image or multi-image fields'), {status:400});
    }
    const imageFiles = Array.isArray(req.files?.images) && req.files.images.length
      ? req.files.images
      : (Array.isArray(req.files?.image) ? req.files.image : []);
    const thumbnailFiles = Array.isArray(req.files?.thumbnails) && req.files.thumbnails.length
      ? req.files.thumbnails
      : (Array.isArray(req.files?.thumbnail) ? req.files.thumbnail : []);
    if (!imageFiles.length) throw Object.assign(new Error("At least one image is required"), {status:400});
    const item = await createSubmission({
      file: imageFiles,
      thumbnailFile: thumbnailFiles,
      body: req.body
    });
    upload.finish(req);
    res.status(201).json(item);
  } catch (error) {
    upload.finish(req);
    next(error);
  }
});

router.patch("/:id", (req, res, next) => {
  try {
    const item = updateSubmission({
      id: Number(req.params.id),
      body: req.body
    });
    res.json(item);
  } catch (error) {
    next(error);
  }
});

router.patch("/:id/review", (req, res, next) => {
  try {
    const item = reviewSubmission({
      id: Number(req.params.id),
      reviewStatus: req.body.reviewStatus
    });
    res.json(item);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
