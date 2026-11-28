import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const shellRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(shellRoot, "../..");
const webDir = path.join(shellRoot, "www");
const serverEnvPath = path.join(repoRoot, "server", ".env");

const copies = [
  "SUDA-Blossom-Map.html",
  "shared-image-upload.js",
  "shared-submission-skills.js",
  "shared-submission-agent.js",
  "mobile/app-shell/web",
  "frontend",
  "docs/PRIVACY_AND_SUBMISSION_POLICY.md"
];

fs.rmSync(webDir, { recursive: true, force: true });
fs.mkdirSync(webDir, { recursive: true });

for (const relativePath of copies) {
  const source = path.join(repoRoot, relativePath);
  const target = path.join(webDir, relativePath);
  fs.cpSync(source, target, { recursive: true });
}

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, "utf8");
  const result = {};
  raw.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return;
    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex <= 0) return;
    const key = trimmed.slice(0, separatorIndex).trim();
    let value = trimmed.slice(separatorIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  });
  return result;
}

function buildApiBaseCandidates(primaryBase) {
  const candidates = [];
  const seen = new Set();

  function pushCandidate(value) {
    const normalized = String(value || "").trim().replace(/\/+$/, "");
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    candidates.push(normalized);
  }

  pushCandidate(primaryBase);
  pushCandidate("http://127.0.0.1:3300");

  const hostName = String(os.hostname() || "").replace(/\.local$/i, "");
  if (hostName) {
    pushCandidate(`http://${hostName}.local:3300`);
  }

  function isPrivateLanIPv4(address) {
    return /^10\./.test(address)
      || /^192\.168\./.test(address)
      || /^172\.(1[6-9]|2\d|3[0-1])\./.test(address);
  }

  const interfaces = os.networkInterfaces();
  Object.values(interfaces).forEach((entries) => {
    (entries || []).forEach((entry) => {
      if (!entry || entry.family !== "IPv4" || entry.internal) return;
      if (!isPrivateLanIPv4(entry.address)) return;
      pushCandidate(`http://${entry.address}:3300`);
    });
  });

  return candidates;
}

const serverEnv = parseEnvFile(serverEnvPath);
const apiBase = process.env.APP_API_BASE || "http://127.0.0.1:3300";
const apiBaseCandidates = buildApiBaseCandidates(apiBase);
const liveDevServerEnabled = String(process.env.APP_USE_DEV_SERVER || "1").trim() !== "0";
const amapJsKey = process.env.APP_AMAP_JS_KEY || serverEnv.AMAP_JS_KEY || "";
const amapServiceHost = process.env.APP_AMAP_SERVICE_HOST
  || `${apiBase}${String(serverEnv.AMAP_SERVICE_HOST || "/_AMapService").startsWith("/") ? "" : "/"}${serverEnv.AMAP_SERVICE_HOST || "/_AMapService"}`;

function isLanUrl(value) {
  return /^http:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/i.test(String(value || ""));
}

function isLocalHostnameUrl(value) {
  return /^http:\/\/[^/]+\.local(?::\d+)?$/i.test(String(value || ""));
}

function pickDevServerUrl() {
  if (process.env.APP_DEV_SERVER_URL) {
    return String(process.env.APP_DEV_SERVER_URL).trim().replace(/\/+$/, "");
  }
  if (process.env.APP_API_BASE) return apiBaseCandidates[0];
  const preferredLan = apiBaseCandidates.find((candidate) => isLanUrl(candidate));
  if (preferredLan) return preferredLan;
  const preferredLocalHostname = apiBaseCandidates.find((candidate) => isLocalHostnameUrl(candidate));
  if (preferredLocalHostname) return preferredLocalHostname;
  return apiBaseCandidates[0] || apiBase;
}

const devServerUrl = liveDevServerEnabled ? pickDevServerUrl() : "";
const capacitorConfig = {
  appId: "com.suda.blossommap",
  appName: "Soochow Campus Map",
  webDir: "www",
  bundledWebRuntime: false,
  packageClassList: ["NativePhotoPlugin"],
  ios: {
    contentInset: "never"
  }
};

if (devServerUrl) {
  capacitorConfig.server = {
    url: devServerUrl,
    cleartext: devServerUrl.startsWith("http://"),
    allowNavigation: [new URL(devServerUrl).host]
  };
}

fs.writeFileSync(
  path.join(shellRoot, "capacitor.config.json"),
  `${JSON.stringify(capacitorConfig, null, 2)}\n`,
  "utf8"
);

const runtimeLines = [
  `window.__APP_API_BASE__ = ${JSON.stringify(apiBase)};`,
  `window.__AMAP_JS_KEY__ = ${JSON.stringify(amapJsKey)};`,
  `window.__AMAP_SERVICE_HOST__ = ${JSON.stringify(amapServiceHost)};`
];
// 仅开发服务器模式才写入本机候选地址；打包模式只认显式/内置后端，避免误连另一套有数据的后端。
if (liveDevServerEnabled) {
  runtimeLines.push(`window.__APP_API_BASE_CANDIDATES__ = ${JSON.stringify(apiBaseCandidates)};`);
}
const runtimeConfig = runtimeLines.join("\n") + "\n";
fs.writeFileSync(path.join(webDir, "app-runtime-config.js"), runtimeConfig, "utf8");

const indexHtml = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>Soochow Campus Map</title>
    <meta http-equiv="refresh" content="0; url=./SUDA-Blossom-Map.html" />
  </head>
  <body>
    <p>Redirecting to FrontendPage...</p>
    <script>window.location.replace("./SUDA-Blossom-Map.html");</script>
  </body>
</html>
`;

fs.writeFileSync(path.join(webDir, "index.html"), indexHtml, "utf8");
console.log(`Synced web assets to ${webDir}`);
