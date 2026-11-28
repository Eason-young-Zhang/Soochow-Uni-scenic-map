const express = require("express");
const review = require("../services/submissionV2ReviewService");
const { getDb } = require("../db");
const { getFlowerById } = require("../services/flowerService");

const router = express.Router();
router.get("/submissions", (req, res, next) => {
  try { res.json(review.listSubmissions(req.query)); }
  catch (error) { next(error); }
});
router.get("/submissions/:id", (req, res, next) => {
  try { res.json(review.getSubmission(Number(req.params.id))); }
  catch (error) { next(error); }
});
router.post("/submissions/:id/actions", (req, res, next) => {
  try { res.json(review.reviewSubmission(Number(req.params.id), req.body, req.adminUser)); }
  catch (error) { next(error); }
});
router.post("/submissions/:id/images/:imageId/block", (req, res, next) => {
  try { res.json(review.blockSubmissionImage(Number(req.params.id), Number(req.params.imageId), req.body, req.adminUser)); }
  catch (error) { next(error); }
});
router.patch("/submissions/:id", (req, res, next) => {
  try { res.json(review.editSubmission(Number(req.params.id), req.body, req.adminUser)); }
  catch (error) { next(error); }
});
router.get("/flowers/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const flower = await getFlowerById({ id, includeDeleted: true });
    const state = getDb().prepare("SELECT version, removed_at, cover_image_id FROM flowers WHERE id=?").get(id);
    if (!state) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Flower not found" } });
    res.json({ ...flower, version: state.version, removedAt: state.removed_at, coverImageId: state.cover_image_id });
  } catch (error) { next(error); }
});
router.patch("/flowers/:id", (req, res, next) => {
  try { res.json(review.editFlower(Number(req.params.id), req.body, req.adminUser)); }
  catch (error) { next(error); }
});
router.get("/review-events", (req, res, next) => {
  try { res.json(review.listReviewEvents(req.query)); }
  catch (error) { next(error); }
});
router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  res.status(error.status || 500).json({
    error: { code: error.status ? error.code : "INTERNAL_ERROR", message: error.status ? error.message : "Unexpected server error" }
  });
});

module.exports = router;
