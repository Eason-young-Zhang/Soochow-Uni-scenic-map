// 开发辅助脚本：清空投稿与非 seed 花点数据，并清理上传目录。
const fs = require("fs");
const path = require("path");
const { getDb } = require("../db");
const config = require("../config");

function safeRemoveUploadFiles(uploadDir) {
  if (!fs.existsSync(uploadDir)) {
    return 0;
  }
  let removed = 0;
  const entries = fs.readdirSync(uploadDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(uploadDir, entry.name);
    if (entry.isFile()) {
      fs.rmSync(fullPath, { force: true });
      removed += 1;
      continue;
    }
    if (entry.isDirectory()) {
      fs.rmSync(fullPath, { recursive: true, force: true });
      removed += 1;
    }
  }
  return removed;
}

function cleanUserData() {
  const db = getDb();

  const submissionDeleted = db.prepare("DELETE FROM submissions").run().changes;
  const flowersDeleted = db
    .prepare("DELETE FROM flowers WHERE source_kind IS NULL OR source_kind != 'seed'")
    .run().changes;
  db.prepare("UPDATE flowers SET deleted_at = '' WHERE source_kind = 'seed'").run();

  const removedUploadEntries = safeRemoveUploadFiles(config.uploadDir);

  console.log("User data cleaned.");
  console.log(`- submissions removed: ${submissionDeleted}`);
  console.log(`- non-seed flowers removed: ${flowersDeleted}`);
  console.log(`- upload entries removed: ${removedUploadEntries}`);
  console.log("- seed flowers and TestPic assets kept");
}

if (require.main === module) {
  cleanUserData();
}

module.exports = {
  cleanUserData
};
