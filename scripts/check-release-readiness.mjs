#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "..");

const args = process.argv.slice(2);
const strict = args.includes("--strict");
const json = args.includes("--json");
const nextVersion = readFlagValue("--next-version");

const requiredFiles = [
  "CURRENT_VERSION.txt",
  "CHANGELOG.md",
  "AGENTS.md",
  "docs/RELEASE_WORKFLOW.md",
  "docs/RELEASE_SCRIPT_CHECKLIST.md",
  "docs/DEV_WORKFLOW.md",
  "docs/MIGRATION_MANIFEST.md",
  "docs/PRIVACY_AND_SUBMISSION_POLICY.md"
];

const stableScriptCandidates = [
  "scripts/start-stable.ps1",
  "scripts/start-stable.cmd",
  "start-stable.cmd",
  "start-stable.ps1"
];

const runtimePatterns = [
  "server/.env",
  "server/data/*.db*",
  "server/data/*.sqlite*",
  "server/uploads/",
  "server/logs/",
  "server/node_modules/"
];

const recommendedEnvKeys = [
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD",
  "ADMIN_LOG_PATH",
  "DB_PATH",
  "UPLOAD_DIR",
  "AMAP_JS_KEY",
  "AMAP_SECURITY_JSCODE"
];

const report = {
  repoRoot,
  strict,
  nextVersion: nextVersion || null,
  blockers: [],
  warnings: [],
  info: []
};

const existingRequiredFiles = requiredFiles.filter((file) => exists(file));
const missingRequiredFiles = requiredFiles.filter((file) => !exists(file));
if (missingRequiredFiles.length) {
  report.blockers.push(`缺少关键发布文件：${missingRequiredFiles.join(", ")}`);
}

const stableScriptMatches = stableScriptCandidates.filter((file) => exists(file));
if (stableScriptMatches.length) {
  report.info.push(`检测到 stable 启动入口：${stableScriptMatches.join(", ")}`);
} else {
  report.warnings.push("当前 repo 未检测到 start-stable 入口；如 stable 启动脚本只存在于 stable 机器，请在发布记录中明确说明。");
}

const currentVersionText = readText("CURRENT_VERSION.txt");
const changelogText = readText("CHANGELOG.md");

const currentStableRelease = matchLineValue(currentVersionText, /^Current Stable Release:\s*(.+)$/m);
const currentWorkingVersion = matchLineValue(currentVersionText, /^Current Working Version:\s*(.+)$/m);
const frozenSnapshots = Array.from(currentVersionText.matchAll(/^\-\s*`\.\/versions\/([^`]+)`\s*$/gm)).map((match) => match[1]);

if (!currentStableRelease) {
  report.blockers.push("CURRENT_VERSION.txt 缺少 `Current Stable Release`。");
}
if (!currentWorkingVersion) {
  report.blockers.push("CURRENT_VERSION.txt 缺少 `Current Working Version`。");
}

if (!/^# CHANGELOG/m.test(changelogText)) {
  report.blockers.push("CHANGELOG.md 缺少主标题。");
}
if (!/^## Unreleased/m.test(changelogText)) {
  report.blockers.push("CHANGELOG.md 缺少 `## Unreleased` 区块。");
}

if (currentStableRelease && !new RegExp(`^##\\s+${escapeRegExp(currentStableRelease)}\\b`, "m").test(changelogText)) {
  report.warnings.push(`CHANGELOG.md 中未找到当前 stable 版本标题：${currentStableRelease}`);
}

if (nextVersion) {
  if (!/^V\d+\.\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9.]+)?$/.test(nextVersion)) {
    report.warnings.push(`版本号格式看起来不标准：${nextVersion}`);
  }
  if (currentStableRelease && nextVersion === currentStableRelease) {
    report.blockers.push(`下一发布版本 ${nextVersion} 与当前 stable 版本相同。`);
  }
  if (exists(path.join("versions", nextVersion))) {
    const message = `快照目录已存在：versions/${nextVersion}`;
    if (strict) {
      report.blockers.push(message);
    } else {
      report.warnings.push(message);
    }
  }
  if (frozenSnapshots.includes(nextVersion)) {
    report.warnings.push(`CURRENT_VERSION.txt 的 Frozen Snapshots 已包含 ${nextVersion}，请确认是否是重复发布。`);
  }
}

const gitStatus = readGitStatus();
if (gitStatus.error) {
  report.warnings.push(`无法读取 git status：${gitStatus.error}`);
} else {
  const dirtyFiles = gitStatus.files;
  if (dirtyFiles.length) {
    report.info.push(`当前工作区存在 ${dirtyFiles.length} 个变更文件。`);
  } else {
    report.info.push("当前工作区无未提交改动。");
  }
  const runtimeDirtyFiles = dirtyFiles.filter(isRuntimePath);
  if (runtimeDirtyFiles.length) {
    const message = `检测到 runtime 相关脏文件：${runtimeDirtyFiles.join(", ")}`;
    if (strict) {
      report.blockers.push(message);
    } else {
      report.warnings.push(message);
    }
  }
}

const runtimeArtifacts = findRuntimeArtifacts();
if (runtimeArtifacts.length) {
  report.info.push(`检测到本地 runtime 文件/目录：${runtimeArtifacts.join(", ")}`);
}

const backupArtifacts = findBackupArtifacts();
if (backupArtifacts.length) {
  report.info.push(`检测到运行数据备份：${backupArtifacts.slice(0, 3).join(", ")}${backupArtifacts.length > 3 ? ` 等 ${backupArtifacts.length} 项` : ""}`);
} else {
  report.warnings.push("未检测到 backups/ 下的运行数据备份；请按 docs/MIGRATION_MANIFEST.md 核对真实数据路径并验证恢复，目录存在不等于备份有效。");
}

const envCheck = inspectEnvExample();
if (envCheck.missingKeys.length) {
  report.warnings.push(`server/.env.example 缺少推荐配置项：${envCheck.missingKeys.join(", ")}`);
}
if (!envCheck.adminAuthDocumented) {
  report.warnings.push("server/.env.example 未清晰标注后台认证配置，上线前需确认 ADMIN_USERNAME / ADMIN_PASSWORD。");
}

if (!readText("docs/PRIVACY_AND_SUBMISSION_POLICY.md").includes("Location Handling")) {
  report.warnings.push("隐私与投稿政策文档未检测到位置处理说明，请确认投稿定位、图片与审核流程说明完整。");
}

const docMentionsStableScript = existingRequiredFiles
  .filter((file) => file.startsWith("docs/"))
  .filter((file) => readText(file).includes("start-stable"));
if (docMentionsStableScript.length && !stableScriptMatches.length) {
  report.warnings.push(`这些文档提到了 stable 启动脚本，但当前 repo 未找到对应入口：${docMentionsStableScript.join(", ")}`);
}

const ok = report.blockers.length === 0;
if (json) {
  process.stdout.write(`${JSON.stringify({ ok, ...report }, null, 2)}\n`);
  process.exit(ok ? 0 : 1);
}

printLine(`Release Readiness Check`);
printLine(`repo: ${repoRoot}`);
if (currentStableRelease) printLine(`current stable: ${currentStableRelease}`);
if (currentWorkingVersion) printLine(`current working: ${currentWorkingVersion}`);
if (nextVersion) printLine(`next version: ${nextVersion}`);
printLine("");

printSection("Blockers", report.blockers);
printSection("Warnings", report.warnings);
printSection("Info", report.info);

if (!report.blockers.length && !report.warnings.length) {
  printLine("状态：可继续进入发布步骤。");
} else if (!report.blockers.length) {
  printLine("状态：可以继续，但建议先处理 warnings。");
} else {
  printLine("状态：存在 blockers，建议先修正再继续。");
}

process.exit(ok ? 0 : 1);

function readFlagValue(flagName) {
  const index = args.indexOf(flagName);
  if (index === -1) return "";
  return String(args[index + 1] || "").trim();
}

function exists(relativePath) {
  return fs.existsSync(path.join(repoRoot, relativePath));
}

function readText(relativePath) {
  const absolutePath = path.join(repoRoot, relativePath);
  if (!fs.existsSync(absolutePath)) return "";
  return fs.readFileSync(absolutePath, "utf8");
}

function matchLineValue(text, regex) {
  const match = String(text || "").match(regex);
  return match ? String(match[1] || "").trim() : "";
}

function readGitStatus() {
  try {
    const stdout = execSync("git status --short", { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const files = stdout
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.replace(/^[A-Z? ]+\s+/, ""));
    return { files };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function isRuntimePath(relativePath) {
  return [
    "server/.env",
    "server/uploads/",
    "server/logs/",
    "server/node_modules/",
    "server/data/"
  ].some((prefix) => String(relativePath || "").startsWith(prefix));
}

function findRuntimeArtifacts() {
  const artifacts = [];
  const envPath = path.join(repoRoot, "server/.env");
  if (fs.existsSync(envPath)) artifacts.push("server/.env");
  artifacts.push(...findMatchingFiles(path.join(repoRoot, "server/data"), /\.(db|db-journal|db-shm|db-wal|sqlite|sqlite3)$/i, "server/data"));
  ["server/uploads", "server/logs", "server/node_modules"].forEach((relativePath) => {
    const absolutePath = path.join(repoRoot, relativePath);
    if (fs.existsSync(absolutePath)) artifacts.push(relativePath);
  });
  return artifacts;
}

function findBackupArtifacts() {
  const backupDir = path.join(repoRoot, "backups");
  if (!fs.existsSync(backupDir) || !fs.statSync(backupDir).isDirectory()) return [];
  return fs.readdirSync(backupDir)
    .filter((name) => !name.startsWith("."))
    .map((name) => path.posix.join("backups", name))
    .sort()
    .reverse();
}

function inspectEnvExample() {
  const text = readText("server/.env.example");
  const missingKeys = recommendedEnvKeys.filter((key) => !new RegExp(`^${escapeRegExp(key)}=`, "m").test(text));
  return {
    missingKeys,
    adminAuthDocumented: text.includes("ADMIN_USERNAME") && text.includes("ADMIN_PASSWORD") && text.includes("登录保护")
  };
}

function findMatchingFiles(directoryPath, pattern, displayRoot) {
  if (!fs.existsSync(directoryPath) || !fs.statSync(directoryPath).isDirectory()) return [];
  return fs.readdirSync(directoryPath)
    .filter((name) => pattern.test(name))
    .map((name) => path.posix.join(displayRoot.replace(/\\/g, "/"), name));
}

function printSection(title, items) {
  printLine(`${title}:`);
  if (!items.length) {
    printLine("- none");
    printLine("");
    return;
  }
  items.forEach((item) => printLine(`- ${item}`));
  printLine("");
}

function printLine(text) {
  process.stdout.write(`${text}\n`);
}

function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
