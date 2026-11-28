// 围栏路由：提供校区围栏的增删改查接口。
const express = require("express");
const { createFence, listFences, updateFence, deleteFence } = require("../services/fenceService");

const router = express.Router();

router.get("/", (req, res) => {
  res.json({
    items: listFences()
  });
});

router.post("/", (req, res, next) => {
  try {
    const item = createFence({ body: req.body });
    res.status(201).json(item);
  } catch (error) {
    next(error);
  }
});

router.patch("/:id", (req, res, next) => {
  try {
    const item = updateFence({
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
    const result = deleteFence({ id: Number(req.params.id) });
    res.json(result);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
