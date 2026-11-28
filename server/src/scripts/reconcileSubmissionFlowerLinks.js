// 一次性修复脚本：用于历史库中 submission/flower 关联错位的人工修复。
// 非常规运行时入口；使用前先备份数据库，详见 docs/BACKUP_RESTORE_RUNBOOK.md。
// 链接修复脚本：巡检并修复 submissions 与 flowers 的一对一映射关系。
const Database = require("better-sqlite3");
const config = require("../config");

function toInt(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function main() {
  const apply = process.argv.includes("--apply");
  const db = new Database(config.dbPath, { readonly: !apply, fileMustExist: true });
  db.pragma("foreign_keys = ON");
  const approvedSubmissions = db
    .prepare("SELECT id, review_status, approved_flower_id FROM submissions WHERE review_status = 'approved' ORDER BY id ASC")
    .all();
  const nonApprovedWithLink = db
    .prepare("SELECT id, review_status, approved_flower_id FROM submissions WHERE review_status != 'approved' AND approved_flower_id IS NOT NULL ORDER BY id ASC")
    .all();

  let fixedApprovedFlowerId = 0;
  let fixedSubmissionId = 0;
  let unresolvedConflicts = 0;
  let clearedNonApprovedLinks = 0;

  const setApprovedFlowerId = db.prepare("UPDATE submissions SET approved_flower_id = ? WHERE id = ?");
  const setSubmissionId = db.prepare("UPDATE flowers SET submission_id = ?, source_kind = ?, updated_at = ? WHERE id = ?");
  const now = new Date().toISOString();

  approvedSubmissions.forEach((submission) => {
    const sid = toInt(submission.id);
    const approvedFlowerId = toInt(submission.approved_flower_id);
    const byApprovedId = approvedFlowerId > 0
      ? db.prepare("SELECT id, submission_id FROM flowers WHERE id = ?").get(approvedFlowerId)
      : null;
    const bySubmission = db.prepare("SELECT id FROM flowers WHERE submission_id = ? ORDER BY id DESC LIMIT 1").get(sid);

    if (!byApprovedId && !bySubmission) {
      unresolvedConflicts += 1;
      return;
    }
    if (!byApprovedId && bySubmission) {
      if (apply) setApprovedFlowerId.run(toInt(bySubmission.id), sid);
      fixedApprovedFlowerId += 1;
      return;
    }
    if (byApprovedId && !bySubmission && toInt(byApprovedId.submission_id) > 0 && toInt(byApprovedId.submission_id) !== sid) {
      unresolvedConflicts += 1;
      return;
    }
    if (byApprovedId && !bySubmission) {
      if (apply) setSubmissionId.run(sid, "submission-approved", now, toInt(byApprovedId.id));
      fixedSubmissionId += 1;
      return;
    }
    if (byApprovedId && bySubmission) {
      const linkedId = toInt(bySubmission.id);
      const approvedId = toInt(byApprovedId.id);
      if (linkedId !== approvedId) {
        unresolvedConflicts += 1;
        return;
      }
      const linkedSubmissionId = toInt(byApprovedId.submission_id);
      if (linkedSubmissionId !== sid) {
        if (apply) setSubmissionId.run(sid, "submission-approved", now, approvedId);
        fixedSubmissionId += 1;
      }
    }
  });

  // Non-approved records may retain a link to a withdrawn flower for reapproval.
  db.close();

  const summary = {
    mode: apply ? "apply" : "dry-run",
    approvedCount: approvedSubmissions.length,
    nonApprovedLinkedCount: nonApprovedWithLink.length,
    fixedApprovedFlowerId,
    fixedSubmissionId,
    clearedNonApprovedLinks,
    unresolvedConflicts
  };
  console.log(JSON.stringify(summary, null, 2));
}

if (require.main === module) {
  main();
}
