const fs = require("fs");
const path = require("path");
const config = require("../config");
const { resolveMigrationsDir } = require("../services/migrationService");

function toTimestamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds())
  ].join("");
}

function sanitizeName(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function main() {
  const rawName = process.argv.slice(2).join(" ");
  const name = sanitizeName(rawName);
  if (!name) {
    console.error("Usage: npm run db:migrate:new -- add_some_change");
    process.exit(1);
    return;
  }

  const migrationsDir = resolveMigrationsDir(config.rootDir);
  fs.mkdirSync(migrationsDir, { recursive: true });

  const fileName = `${toTimestamp(new Date())}_${name}.js`;
  const filePath = path.resolve(migrationsDir, fileName);
  const template = `module.exports = {
  description: "${name.replace(/_/g, " ")}",
  up(db, helpers) {
    // Example:
    // helpers.addColumnIfMissing("flowers", "new_column", "new_column TEXT DEFAULT ''");
    // helpers.createIndexIfMissing("idx_flowers_new_column", "CREATE INDEX IF NOT EXISTS idx_flowers_new_column ON flowers(new_column)");
  }
};
`;

  fs.writeFileSync(filePath, template, { encoding: "utf8", flag: "wx" });
  console.log(`[db:migrate:new] created ${filePath}`);
}

main();
