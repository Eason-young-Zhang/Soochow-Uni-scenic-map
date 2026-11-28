// 花种路由：维护花种字典及别名配置，供前后台统一使用。
const express = require("express");
const {
  listFlowerTypes,
  createFlowerType,
  updateFlowerType,
  deleteFlowerType
} = require("../services/flowerTypeService");

const router = express.Router();

router.get("/", (req, res) => {
  res.json({
    items: listFlowerTypes({ includeInactive: req.query.includeInactive !== "0" })
  });
});

router.post("/", (req, res, next) => {
  try {
    const item = createFlowerType({ body: req.body });
    res.status(201).json(item);
  } catch (error) {
    next(error);
  }
});

router.patch("/:id", (req, res, next) => {
  try {
    const item = updateFlowerType({
      id: Number(req.params.id),
      body: req.body
    });
    res.json(item);
  } catch (error) {
    next(error);
  }
});

router.delete("/:id", (req, res, next) => {
  try {
    const item = deleteFlowerType({ id: Number(req.params.id) });
    res.json(item);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
