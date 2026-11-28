const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { validateSecurityConfig } = require("../src/security");
const { errorHandler } = require("../src/middleware/errorHandler");
const { appendAuditLog } = require("../src/services/adminAuditService");

function mockResponse() {
  return {
    code: 0,
    body: null,
    status(code) { this.code = code; return this; },
    json(payload) { this.body = payload; return this; }
  };
}

test("production requires an explicit non-wildcard CORS origin", () => {
  const base = { nodeEnv: "production", host: "0.0.0.0", adminAuthBypass: false, adminUsername: "admin", adminPassword: "secret" };
  assert.throws(() => validateSecurityConfig({ ...base, allowedOrigin: "*" }), /ALLOWED_ORIGIN/);
  assert.throws(() => validateSecurityConfig({ ...base, allowedOrigin: "" }), /ALLOWED_ORIGIN/);
  assert.throws(() => validateSecurityConfig({ ...base, allowedOrigin: "https://a.example, https://b.example" }), /ALLOWED_ORIGIN/);
  assert.doesNotThrow(() => validateSecurityConfig({ ...base, allowedOrigin: "https://map.example" }));
  // 开发/测试环境仍允许通配，便于本地调试。
  assert.doesNotThrow(() => validateSecurityConfig({ ...base, nodeEnv: "test", allowedOrigin: "*" }));
});

test("5xx responses hide internal error messages; 4xx messages are preserved", () => {
  const server = mockResponse();
  errorHandler(Object.assign(new Error("SQLITE_ERROR: no such table flowers"), { status: 500 }),
    { method: "GET", baseUrl: "", path: "/api/x", body: {} }, server, () => {});
  assert.equal(server.code, 500);
  assert.equal(server.body.message, "Unexpected server error");

  const client = mockResponse();
  errorHandler(Object.assign(new Error("invalid coordinates"), { status: 400 }),
    { method: "GET", baseUrl: "", path: "/api/x", body: {} }, client, () => {});
  assert.equal(client.code, 400);
  assert.equal(client.body.message, "invalid coordinates");

  const weather = mockResponse();
  errorHandler(Object.assign(new Error("weather provider unavailable"), { status: 503, code: "WEATHER_UNAVAILABLE" }),
    { method: "GET", baseUrl: "", path: "/api/weather/current", body: {} }, weather, () => {});
  assert.equal(weather.code, 503);
  assert.equal(weather.body.message, "weather provider unavailable");
});

test("audit append failure never throws into response handlers", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "suda-audit-hardening-"));
  const blocker = path.join(dir, "not-a-directory");
  fs.writeFileSync(blocker, "x");
  assert.doesNotThrow(() => appendAuditLog(path.join(blocker, "audit.log"), { action: "mutation:test" }));
});
