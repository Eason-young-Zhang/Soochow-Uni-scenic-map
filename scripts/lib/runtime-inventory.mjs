import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../server/package.json', import.meta.url));
const Database = require('better-sqlite3');
const expectedTables = ['campus_fences', 'flowers', 'submissions', 'flower_images', 'submission_images', 'fences', 'flower_types', 'schema_migrations'];
const quote = name => '"' + name.replaceAll('"', '""') + '"';

export function inspectRuntime({ dbPath, uploadDir, testPicDir }) {
  const db = new Database(path.resolve(dbPath), { readonly: true, fileMustExist: true });
  try {
    db.pragma('query_only = ON');
    return db.transaction(() => {
      const report = { mode: 'readonly', database: path.resolve(dbPath), uploads: uploadDir ? path.resolve(uploadDir) : null,
        integrity: db.pragma('quick_check'), foreignKeyViolations: db.pragma('foreign_key_check'), schema: {}, counts: {}, dataFingerprints: {}, issues: [], media: {} };
      const rows = {};
      const tables = [...new Set([...expectedTables, ...db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(row => row.name)])];
      for (const table of tables) {
        if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) {
          report.schema[table] = null; continue;
        }
        report.schema[table] = db.pragma(`table_info(${quote(table)})`).map(({ name, type }) => ({ name, type }));
        report.counts[table] = db.prepare(`SELECT COUNT(*) AS n FROM ${quote(table)}`).get().n;
        const canonicalRows = db.prepare(`SELECT * FROM ${quote(table)}`).all().map(row => JSON.stringify(row)).sort();
        report.dataFingerprints[table] = crypto.createHash('sha256').update(JSON.stringify(canonicalRows)).digest('hex');
        // Read only linkage/media fields. Do not export user notes or coordinates.
        const wanted = ['id', 'submission_id', 'flower_id', 'approved_flower_id', 'review_status', 'deleted_at', 'source_kind', 'publication_removed_at', 'image_url', 'thumbnail_url', 'marker_url', 'card_url'];
        const columns = report.schema[table].map(c => c.name).filter(c => wanted.includes(c));
        rows[table] = columns.length ? db.prepare(`SELECT ${columns.map(quote).join(',')} FROM ${quote(table)}`).all() : [];
      }
      const flowers = new Map((rows.flowers || []).map(row => [row.id, row]));
      const submissions = new Map((rows.submissions || []).map(row => [row.id, row]));
      const issue = (kind, table, id, details = {}) => report.issues.push({ kind, table, id, ...details });
      const linked = new Map();
      for (const flower of flowers.values()) {
        if (!flower.submission_id) continue;
        const ids = linked.get(flower.submission_id) || []; ids.push(flower.id); linked.set(flower.submission_id, ids);
        const submission = submissions.get(flower.submission_id);
        if (!submission) issue('missing-submission', 'flowers', flower.id, { submissionId: flower.submission_id });
        else if (submission.approved_flower_id !== flower.id) issue('backlink-mismatch', 'flowers', flower.id, { submissionId: submission.id, approvedFlowerId: submission.approved_flower_id });
        if (submission && submission.review_status !== 'approved' && !flower.deleted_at) issue('unapproved-flower-visible', 'flowers', flower.id, { submissionId: submission.id });
      }
      for (const [id, flowerIds] of linked) if (flowerIds.length > 1) issue('duplicate-submission-link', 'submissions', id, { flowerIds });
      for (const submission of submissions.values()) {
        if (!submission.approved_flower_id) {
          if (submission.review_status === 'approved' && !submission.publication_removed_at) issue('approved-without-link', 'submissions', submission.id);
          continue;
        }
        const flower = flowers.get(submission.approved_flower_id);
        if (!flower) issue('missing-flower', 'submissions', submission.id, { flowerId: submission.approved_flower_id });
        else if (flower.submission_id !== submission.id) issue('forward-link-mismatch', 'submissions', submission.id, { flowerId: flower.id, submissionId: flower.submission_id });
      }
      for (const [table, parent, key] of [['flower_images', flowers, 'flower_id'], ['submission_images', submissions, 'submission_id']]) {
        for (const row of rows[table] || []) if (!parent.has(row[key])) issue('missing-image-parent', table, row.id, { parentId: row[key] });
      }
      const references = new Map();
      for (const table of ['flowers', 'submissions', 'flower_images', 'submission_images']) {
        for (const row of rows[table] || []) for (const column of ['image_url', 'thumbnail_url', 'marker_url', 'card_url']) {
          const url = row[column]; if (!url) continue;
          const refs = references.get(url) || []; refs.push({ table, id: row.id, column }); references.set(url, refs);
        }
      }
      const protectedUploads = new Set();
      const missing = [], unchecked = [], unsafe = [];
      for (const [url, refs] of references) {
        const match = /^\/(uploads|TestPic)\/([^/?#]+)$/.exec(url);
        if (!match) { unchecked.push({ url, references: refs }); continue; }
        let filename;
        try { filename = decodeURIComponent(match[2]); } catch { unsafe.push({ url }); continue; }
        if (filename === '.' || filename === '..' || /[/\\\0]/.test(filename)) { unsafe.push({ url }); continue; }
        const root = match[1] === 'uploads' ? uploadDir : testPicDir;
        if (match[1] === 'uploads') {
          protectedUploads.add(filename);
          // Protect siblings, including legacy 512 files, even when only the cover is stored.
          const base = filename.replace(/-(processed|thumb|marker64|card256)\.jpg$/i, '');
          if (base !== filename) for (const suffix of ['processed','thumb','marker64','card256']) protectedUploads.add(`${base}-${suffix}.jpg`);
        }
        if (!root) { unchecked.push({ url, references: refs }); continue; }
        const target = path.join(root, filename);
        if (!fs.existsSync(target)) missing.push({ url, references: refs });
        else if (fs.lstatSync(target).isSymbolicLink()) unsafe.push({ url, reason: 'symlink-not-followed' });
      }
      let files = null;
      if (uploadDir && fs.existsSync(uploadDir)) files = fs.readdirSync(uploadDir, { withFileTypes: true });
      report.media = { referenceCount: references.size, missing, unchecked, unsafe,
        uploadFileCount: files ? files.filter(f => f.isFile()).length : null,
        orphanCandidates: files ? files.filter(f => f.isFile() && !protectedUploads.has(f.name)).map(f => f.name).sort() : null,
        orphanDetails: files ? files.filter(f => f.isFile() && !protectedUploads.has(f.name)).map(f => {
          const stat = fs.statSync(path.join(uploadDir, f.name));
          return {name:f.name, bytes:stat.size, modifiedAt:stat.mtime.toISOString(), reviewAfter: new Date(stat.mtimeMs + 86400000).toISOString(), oldEnoughForReview:Date.now()-stat.mtimeMs>=86400000};
        }) : null,
        uninspectedEntries: files ? files.filter(f => !f.isFile()).map(f => f.name).sort() : null,
        note: 'Candidates are not deletion authorization. Inventory is not a coordinated database/filesystem backup.' };
      return report;
    })();
  } finally { db.close(); }
}
