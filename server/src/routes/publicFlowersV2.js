const express = require("express");
const { listFeaturedVantagePoints, listPublicObservations } = require("../services/publicObservationsService");
const { getFlowerById } = require("../services/flowerService");

const router = express.Router();
router.get("/:id/observations", (req, res, next) => {
  try { res.json(listPublicObservations(Number(req.params.id), req.query)); }
  catch (error) { next(error); }
});
router.get("/:id", async (req, res, next) => {
  try {
    const flower = await getFlowerById({ id: Number(req.params.id) });
    const cover = flower.images.find(image => image.imageUrl === flower.coverImageUrl);
    // 公开 v2 DTO 白名单：不返回 v1 内部链接字段（submissionId/sourceKind/locationSource/deletedAt 等）。
    res.json({
      id: flower.id,
      name: flower.name,
      type: flower.type,
      customType: flower.customType,
      status: flower.status,
      period: flower.period,
      bloomDays: flower.bloomDays,
      locationText: flower.locationText,
      note: flower.note,
      lng: flower.lng,
      lat: flower.lat,
      months: flower.months,
      flowerTags: flower.flowerTags,
      locationSource: flower.locationSource,
      imageUrl: flower.imageUrl,
      coverImageUrl: flower.coverImageUrl,
      thumbnailUrl: flower.thumbnailUrl,
      markerUrl: flower.markerUrl,
      cardUrl: flower.cardUrl,
      images: flower.images,
      phenology: flower.phenology,
      createdAt: flower.createdAt,
      updatedAt: flower.updatedAt,
      coverImage: flower.coverImageUrl
        ? { id: cover?.id ?? null, url: flower.coverImageUrl, thumbnailUrl: flower.thumbnailUrl || flower.coverImageUrl }
        : null,
      featuredVantagePoints: listFeaturedVantagePoints(flower.id)
    });
  } catch (error) { next(error); }
});
router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  res.status(error.status || 500).json({
    error: { code: error.status === 404 ? "NOT_FOUND" : error.code || "INTERNAL_ERROR",
      message: error.status ? error.message : "Unexpected server error" }
  });
});
module.exports = router;
