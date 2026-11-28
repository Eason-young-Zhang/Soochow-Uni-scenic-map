// 全局错误处理中间件：统一格式化上传错误与接口异常响应。
const multer = require("multer");

function notFoundHandler(req, res) {
  res.status(404).json({
    error: "NOT_FOUND",
    message: "Route not found"
  });
}

function normalizeMulterError(error) {
  if (!(error instanceof multer.MulterError)) return error;

  if (error.code === "LIMIT_FILE_SIZE") {
    const mapped = new Error("Image too large. Please upload a file within the configured size limit.");
    mapped.code = "FILE_TOO_LARGE";
    mapped.status = 413;
    return mapped;
  }

  const mapped = new Error(error.message || "Upload validation failed");
  mapped.code = "UPLOAD_FAILED";
  mapped.status = 400;
  return mapped;
}

function errorHandler(error, req, res, next) {
  const normalized = normalizeMulterError(error);
  const status = normalized.status || 500;

  console.error("Request failed:", {
    method: req.method,
    path: req.baseUrl + req.path,
    status,
    code: normalized.code || "INTERNAL_ERROR",
    message: normalized.message || "Unexpected server error",
    bodyKeys: req && req.body ? Object.keys(req.body) : [],
    hasFile: Boolean(req.file),
    fileFields: req && req.files ? Object.keys(req.files) : []
  });

  // 5xx 只返回通用文案，避免把数据库/内部错误细节泄露给客户端；
  // 4xx 保留可操作的消息。已知的可公开 5xx 错误码（如天气不可用）保留原文。
  const safeServerCodes = new Set(["WEATHER_UNAVAILABLE"]);
  const exposeMessage = status < 500 || safeServerCodes.has(normalized.code);
  res.status(status).json({
    error: normalized.code || "INTERNAL_ERROR",
    message: exposeMessage ? (normalized.message || "Request failed") : "Unexpected server error"
  });
}

module.exports = {
  notFoundHandler,
  errorHandler
};
