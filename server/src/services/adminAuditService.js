// 管理员审计日志服务：将登录和管理操作记录为逐行 JSON，便于追溯。
const fs = require("fs");
const path = require("path");

// 审计日志按行追加、只读尾部即可满足查询；限制单次读取大小，避免大文件整读。
const MAX_LOG_READ_BYTES = 4 * 1024 * 1024;

function readLogTail(logPath, maxBytes) {
  const fd = fs.openSync(logPath, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const length = Math.min(size, maxBytes);
    const buffer = Buffer.alloc(length);
    fs.readSync(fd, buffer, 0, length, size - length);
    let text = buffer.toString("utf8");
    if (size > length) {
      const firstNewline = text.indexOf("\n");
      text = firstNewline === -1 ? "" : text.slice(firstNewline + 1);
    }
    return text;
  } finally {
    fs.closeSync(fd);
  }
}

function safeStringify(value) {
  try {
    return JSON.stringify(value);
  } catch (error) {
    return JSON.stringify({ error: "stringify_failed" });
  }
}

function appendAuditLog(logPath, payload) {
  if (!logPath) return;
  const line = `${safeStringify(payload)}\n`;
  try {
    const dir = path.dirname(logPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.appendFileSync(logPath, line, { encoding: "utf8" });
  } catch (error) {
    // 审计写入失败不能中断业务响应（disk full / 只读卷 / 路径不可写）。
    console.error("admin audit append failed:", error && error.message ? error.message : error);
  }
}

function readAuditEntries(logPath, { limit = 100, action = "" } = {}) {
  if (!logPath || !fs.existsSync(logPath)) {
    return [];
  }
  const maxItems = Math.max(1, Math.min(500, Number(limit) || 100));
  const actionFilter = String(action || "").trim();
  const text = readLogTail(logPath, MAX_LOG_READ_BYTES);
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const entries = [];
  for (let index = lines.length - 1; index >= 0 && entries.length < maxItems; index -= 1) {
    try {
      const entry = JSON.parse(lines[index]);
      if (actionFilter && !String(entry.action || "").includes(actionFilter)) {
        continue;
      }
      entries.push(entry);
    } catch (error) {
      entries.push({
        ts: "",
        action: "audit-log-parse-error",
        detail: {
          line: lines[index].slice(0, 240)
        }
      });
    }
  }
  return entries;
}

module.exports = {
  appendAuditLog,
  readAuditEntries
};
