// 花点路由：提供花点列表、详情与图片管理相关接口。
const express = require("express");
const upload = require("../middleware/upload");
const {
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
  setFlowerThumbnail
} = require("../services/flowerService");

const router = express.Router();

router.get("/", async (req, res, next) => {
  try {
  const view = String(req.query.view || "").trim();
  if (view === "map-lite") {
      res.json({ items: await listFlowersMapLite() });
    return;
  }
  if (view === "admin-lite") {
      res.json({ items: await listFlowersMapLite({ includeDeleted: req.query.includeDeleted === "1" }) });
    return;
  }
    res.json({
      items: await listFlowers({ includeDeleted: req.query.includeDeleted === "1" })
    });
  } catch (error) {
    next(error);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const item = await getFlowerById({ id: Number(req.params.id), includeDeleted: req.canReadDeleted === true });
    res.json(item);
  } catch (error) {
    next(error);
  }
});

router.post("/", (req, res, next) => {
  try {
    const item = createFlower({ body: req.body });
    res.status(201).json(item);
  } catch (error) {
    next(error);
  }
});

router.patch("/:id", (req, res, next) => {
  try {
    const item = updateFlower({
      id: Number(req.params.id),
      body: req.body
    });
    res.json(item);
  } catch (error) {
    next(error);
  }
});

router.patch("/:id/image", upload.single("image"), async (req, res, next) => {
  try {
    const item = await updateFlowerImage({
      id: Number(req.params.id),
      file: req.file
    });
    upload.finish(req);
    res.json(item);
  } catch (error) {
    upload.finish(req);
    next(error);
  }
});

router.post("/:id/images", upload.single("image"), async (req, res, next) => {
  try {
    const item = await addFlowerImage({
      id: Number(req.params.id),
      file: req.file
    });
    upload.finish(req);
    res.json(item);
  } catch (error) {
    upload.finish(req);
    next(error);
  }
});

router.delete("/:id/images/:imageId", async (req, res, next) => {
  try {
    const item = await deleteFlowerImage({
      id: Number(req.params.id),
      imageId: Number(req.params.imageId)
    });
    res.json(item);
  } catch (error) {
    next(error);
  }
});

router.patch("/:id/images/:imageId/thumbnail", async (req, res, next) => {
  try {
    const item = await setFlowerThumbnail({
      id: Number(req.params.id),
      imageId: Number(req.params.imageId)
    });
    res.json(item);
  } catch (error) {
    next(error);
  }
});

router.delete("/:id", (req, res, next) => {
  try {
    const item = deleteFlower({ id: Number(req.params.id) });
    res.json(item);
  } catch (error) {
    next(error);
  }
});

router.delete("/:id/permanent", (req, res, next) => {
  try {
    const item = purgeFlower({ id: Number(req.params.id) });
    res.json(item);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
