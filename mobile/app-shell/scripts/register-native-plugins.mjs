import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const shellRoot = path.resolve(__dirname, "..");
const iosConfigPath = path.join(shellRoot, "ios", "App", "App", "capacitor.config.json");
const nativePlugins = ["NativePhotoPlugin"];

if (!fs.existsSync(iosConfigPath)) {
  console.warn(`iOS Capacitor config not found at ${iosConfigPath}`);
  process.exit(0);
}

const config = JSON.parse(fs.readFileSync(iosConfigPath, "utf8"));
const existing = Array.isArray(config.packageClassList) ? config.packageClassList : [];
config.packageClassList = Array.from(new Set([...existing, ...nativePlugins]));
fs.writeFileSync(iosConfigPath, `${JSON.stringify(config, null, "\t")}\n`, "utf8");

console.log(`Registered native plugins: ${nativePlugins.join(", ")}`);
