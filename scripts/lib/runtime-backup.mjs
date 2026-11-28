import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { inspectRuntime } from './runtime-inventory.mjs';
const require = createRequire(new URL('../../server/package.json', import.meta.url));
const Database = require('better-sqlite3');
function hash(file) {
  const digest = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let position = 0;
    for (;;) {
      const read = fs.readSync(fd, buffer, 0, buffer.length, position);
      if (!read) break;
      digest.update(buffer.subarray(0, read));
      position += read;
    }
  } finally {
    fs.closeSync(fd);
  }
  return digest.digest('hex');
}

function tree(root, prefix = '') {
  if (!fs.existsSync(root)) throw new Error(`Missing source directory: ${root}`);
  const result = {};
  for (const item of fs.readdirSync(root, { withFileTypes: true }).sort((a,b)=>a.name.localeCompare(b.name))) {
    const relative = prefix ? `${prefix}/${item.name}` : item.name;
    const absolute = path.join(root, item.name);
    if (item.isSymbolicLink()) throw new Error(`Symlinks are not backed up: ${absolute}`);
    if (item.isDirectory()) Object.assign(result, tree(absolute, relative));
    else if (item.isFile()) result[relative] = { size: fs.statSync(absolute).size, sha256: hash(absolute) };
    else throw new Error(`Unsupported filesystem entry: ${absolute}`);
  }
  return result;
}
function safeTarget(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.includes('\\') || relative.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Unsafe manifest path');
  const target = path.resolve(root, relative);
  if (!target.startsWith(path.resolve(root) + path.sep)) throw new Error('Unsafe manifest path');
  return target;
}
function copyFiles(source, destination, entries) {
  fs.mkdirSync(destination, { recursive: true });
  for (const relative of Object.keys(entries)) {
    const target = safeTarget(destination, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(safeTarget(source, relative), target, fs.constants.COPYFILE_EXCL);
  }
}
function equal(a,b) { return JSON.stringify(a) === JSON.stringify(b); }
function health(inventory) {
  return { missingMedia: inventory.media.missing, uncheckedMediaCount: inventory.media.unchecked.length,
    unsafeMediaCount: inventory.media.unsafe.length, linkIssueCount: inventory.issues.length,
    foreignKeyViolationCount: inventory.foreignKeyViolations.length,
    databaseOk: inventory.integrity.every(row => Object.values(row).every(value => value === 'ok')) };
}

export async function createRuntimeBackup({ dbPath, uploadDir, testPicDir, outDir }) {
  dbPath=fs.realpathSync(dbPath); uploadDir=fs.realpathSync(uploadDir); testPicDir=fs.realpathSync(testPicDir);
  outDir=path.resolve(outDir);
  if (fs.existsSync(outDir)) throw new Error('Backup destination already exists');
  // Resolve the parent to avoid traversing an alias into the source tree.
  const parent=fs.realpathSync(path.dirname(outDir)); outDir=path.join(parent,path.basename(outDir));
  for (const root of [uploadDir,testPicDir,path.dirname(dbPath)]) {
    if (outDir === root || outDir.startsWith(root+path.sep)) throw new Error('Backup must be outside source runtime directories');
  }
  const before=inspectRuntime({dbPath,uploadDir,testPicDir});
  const uploads=tree(uploadDir), testPics=tree(testPicDir);
  fs.mkdirSync(outDir, { mode: 0o700 });
  try {
    const db=new Database(dbPath,{readonly:true,fileMustExist:true});
    try {await db.backup(path.join(outDir,'app.db'));} finally {db.close();}
    copyFiles(uploadDir,path.join(outDir,'uploads'),uploads);
    copyFiles(testPicDir,path.join(outDir,'TestPic'),testPics);
    const saved=inspectRuntime({dbPath:path.join(outDir,'app.db'),uploadDir:path.join(outDir,'uploads'),testPicDir:path.join(outDir,'TestPic')});
    const after=inspectRuntime({dbPath,uploadDir,testPicDir});
    if (!equal(before.dataFingerprints,saved.dataFingerprints) || !equal(after.dataFingerprints,saved.dataFingerprints)
      || !equal(uploads,tree(uploadDir)) || !equal(testPics,tree(testPicDir))
      || !equal(uploads,tree(path.join(outDir,'uploads'))) || !equal(testPics,tree(path.join(outDir,'TestPic')))) {
      throw new Error('Source changed during backup; stop writers and retry into a new destination');
    }
    const validation=health(saved);
    if (!validation.databaseOk) throw new Error('Backup database integrity check failed');
    const manifest={ format:1, createdAt:new Date().toISOString(), database:'app.db',
      sources:{database:dbPath,uploads:uploadDir,testPics:testPicDir},
      validation, coverageComplete:!validation.missingMedia.length && !validation.uncheckedMediaCount && !validation.unsafeMediaCount && !validation.linkIssueCount && !validation.foreignKeyViolationCount,
      files:tree(outDir), dataFingerprints:saved.dataFingerprints,
      consistency:'SQLite backup API; copied media and database contents checked before/after. Stop writers for release backups.' };
    fs.writeFileSync(path.join(outDir,'backup-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
    return {backupDir:outDir,...verifyRuntimeBackup(outDir)};
  } catch(error) {
    // Preserve partial evidence rather than recursively deleting an arbitrary destination.
    fs.writeFileSync(path.join(outDir,'BACKUP_FAILED.txt'),error.message+'\n',{flag:'wx',mode:0o600});
    throw error;
  }
}

export function verifyRuntimeBackup(backupDir) {
  backupDir=fs.realpathSync(backupDir);
  const manifest=JSON.parse(fs.readFileSync(path.join(backupDir,'backup-manifest.json'),'utf8'));
  if(manifest.format!==1 || manifest.database!=='app.db' || !manifest.files || Array.isArray(manifest.files))throw new Error('Unsupported backup manifest');
  const actual=tree(backupDir);delete actual['backup-manifest.json'];
  for(const relative of Object.keys(manifest.files))safeTarget(backupDir,relative);
  if(!equal(actual,manifest.files))throw new Error('Backup checksum/file inventory mismatch');
  if(!manifest.files['app.db'])throw new Error('Backup database missing');
  const inventory=inspectRuntime({dbPath:path.join(backupDir,'app.db'),uploadDir:path.join(backupDir,'uploads'),testPicDir:path.join(backupDir,'TestPic')});
  if(!equal(inventory.dataFingerprints,manifest.dataFingerprints))throw new Error('Backup database content mismatch');
  const validation=health(inventory);
  if(!validation.databaseOk)throw new Error('Backup database integrity check failed');
  const coverageComplete=!validation.missingMedia.length && !validation.uncheckedMediaCount && !validation.unsafeMediaCount && !validation.linkIssueCount && !validation.foreignKeyViolationCount;
  return {verified:true,coverageComplete,validation,fileCount:Object.keys(actual).length};
}

export function restoreRuntimeBackup({backupDir,outDir,allowIncomplete=false}) {
  const verified=verifyRuntimeBackup(backupDir);
  if(!verified.coverageComplete && !allowIncomplete)throw new Error('Backup contains missing media or data issues; use --allow-incomplete only for recovery inspection');
  outDir=path.resolve(outDir);
  if(fs.existsSync(outDir))throw new Error('Restore destination already exists; live data is never overwritten');
  outDir=path.join(fs.realpathSync(path.dirname(outDir)),path.basename(outDir));
  const source=fs.realpathSync(backupDir);
  if(outDir.startsWith(source+path.sep))throw new Error('Restore destination must be outside backup');
  const manifest=JSON.parse(fs.readFileSync(path.join(backupDir,'backup-manifest.json'),'utf8'));
  fs.mkdirSync(outDir,{mode:0o700});
  copyFiles(backupDir,outDir,manifest.files);
  // Empty galleries are valid and have no file entries in the manifest.
  fs.mkdirSync(path.join(outDir,'uploads'),{recursive:true});fs.mkdirSync(path.join(outDir,'TestPic'),{recursive:true});
  const copied=tree(outDir);
  if(!equal(copied,manifest.files))throw new Error('Restore checksum mismatch');
  const inventory=inspectRuntime({dbPath:path.join(outDir,'app.db'),uploadDir:path.join(outDir,'uploads'),testPicDir:path.join(outDir,'TestPic')});
  if(!equal(inventory.dataFingerprints,manifest.dataFingerprints))throw new Error('Restore database content mismatch');
  return {restoredTo:outDir,...verified};
}
