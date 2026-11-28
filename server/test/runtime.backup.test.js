const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const Database=require('better-sqlite3');

function fixture(dir,missing=false) {
  const source=path.join(dir,'source');fs.mkdirSync(source);
  const dbPath=path.join(source,'live.db'),uploadDir=path.join(source,'uploads'),testPicDir=path.join(source,'TestPic');
  fs.mkdirSync(uploadDir);fs.mkdirSync(testPicDir);
  const db=new Database(dbPath);db.pragma('journal_mode = WAL');
  db.exec("CREATE TABLE flowers(id INTEGER PRIMARY KEY,image_url TEXT); INSERT INTO flowers VALUES(1,'/uploads/flower.jpg'); CREATE TABLE campus_fences(id INTEGER,path_json TEXT); INSERT INTO campus_fences VALUES(9,'[[121,31]]');");
  if(!missing)fs.writeFileSync(path.join(uploadDir,'flower.jpg'),'test image');
  fs.writeFileSync(path.join(source,'.env'),'DO_NOT_COPY=secret');
  return {db,dbPath,uploadDir,testPicDir};
}

test('SQLite backup preserves WAL data, verifies hashes and restores only into a new directory',async()=>{
  const {createRuntimeBackup,verifyRuntimeBackup,restoreRuntimeBackup}=await import('../../scripts/lib/runtime-backup.mjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'suda-backup-'));let db;
  try {
    const input=fixture(dir);db=input.db;
    const outDir=path.join(dir,'backup');
    const report=await createRuntimeBackup({...input,outDir});
    assert.equal(report.verified,true);assert.equal(report.coverageComplete,true);
    assert.equal(fs.existsSync(path.join(outDir,'.env')),false);
    const restored=path.join(dir,'restored');
    assert.equal(restoreRuntimeBackup({backupDir:outDir,outDir:restored}).verified,true);
    const read=new Database(path.join(restored,'app.db'),{readonly:true});
    assert.equal(read.prepare('SELECT path_json FROM campus_fences WHERE id=9').get().path_json,'[[121,31]]');read.close();
    assert.throws(()=>restoreRuntimeBackup({backupDir:outDir,outDir:restored}),/already exists/);
    assert.throws(()=>restoreRuntimeBackup({backupDir:outDir,outDir:path.join(outDir,'nested')}),/outside backup/);
    await assert.rejects(()=>createRuntimeBackup({...input,outDir}),/already exists/);
    fs.writeFileSync(path.join(outDir,'uploads/flower.jpg'),'tampered');
    assert.throws(()=>verifyRuntimeBackup(outDir),/mismatch/);
  } finally {if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('incomplete media stays explicit and symlink sources are rejected',async()=>{
  const {createRuntimeBackup,restoreRuntimeBackup}=await import('../../scripts/lib/runtime-backup.mjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'suda-backup-missing-'));let db;
  try {
    const input=fixture(dir,true);db=input.db;const outDir=path.join(dir,'backup');
    const report=await createRuntimeBackup({...input,outDir});
    assert.equal(report.verified,true);assert.equal(report.coverageComplete,false);
    assert.equal(report.validation.missingMedia.length,1);
    assert.throws(()=>restoreRuntimeBackup({backupDir:outDir,outDir:path.join(dir,'blocked')}),/missing media/);
    assert.equal(fs.existsSync(path.join(dir,'blocked')),false);
    const recovery=restoreRuntimeBackup({backupDir:outDir,outDir:path.join(dir,'recovery'),allowIncomplete:true});
    assert.equal(recovery.coverageComplete,false);
    fs.symlinkSync(path.join(dir,'source/.env'),path.join(input.uploadDir,'secret-link'));
    await assert.rejects(()=>createRuntimeBackup({...input,outDir:path.join(dir,'unsafe')}),/Symlinks/);
  } finally {if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
