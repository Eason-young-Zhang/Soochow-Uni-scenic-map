const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { appendAuditLog, readAuditEntries } = require("../src/services/adminAuditService");

test("admin audit service appends, reads newest first and filters by action", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "suda-audit-"));
  const logPath = path.join(dir, "admin-audit.log");

  appendAuditLog(logPath, { ts: "2026-05-04T00:00:00.000Z", action: "login-success", detail: { user: "admin" } });
  appendAuditLog(logPath, { ts: "2026-05-04T00:01:00.000Z", action: "mutation:flowers", detail: { id: 1 } });

  const all = readAuditEntries(logPath, { limit: 5 });
  assert.equal(all.length, 2);
  assert.equal(all[0].action, "mutation:flowers");
  assert.equal(all[1].action, "login-success");

  const filtered = readAuditEntries(logPath, { action: "login" });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].action, "login-success");
});
