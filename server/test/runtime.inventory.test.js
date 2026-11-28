const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const Database = require('better-sqlite3');

test('inventory reads legacy schema without mutation and detects broken links and media', async () => {
  const { inspectRuntime } = await import('../../scripts/lib/runtime-inventory.mjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'suda-inventory-'));
  try {
    const dbPath=path.join(dir,'legacy.db'),uploadDir=path.join(dir,'uploads');fs.mkdirSync(uploadDir);
    const db=new Database(dbPath);
    db.exec(`CREATE TABLE flowers(id INTEGER PRIMARY KEY,submission_id INTEGER,image_url TEXT,deleted_at TEXT);
      CREATE TABLE submissions(id INTEGER PRIMARY KEY,approved_flower_id INTEGER,review_status TEXT,image_url TEXT);
      CREATE TABLE campus_fences(id INTEGER PRIMARY KEY,name TEXT,path_json TEXT);
      INSERT INTO flowers VALUES(1,2,'/uploads/a-processed.jpg',''),(3,2,'/TestPic/seed.jpg',''),(4,99,'','');
      INSERT INTO submissions VALUES(2,88,'rejected','/uploads/missing-processed.jpg');
      INSERT INTO campus_fences VALUES(1,'preserved','[[121,31]]');`);db.close();
    for(const filename of ['a-processed.jpg','a-card256.jpg','a-thumb.jpg','orphan.jpg'])fs.writeFileSync(path.join(uploadDir,filename),'fixture');
    const digest=()=>crypto.createHash('sha256').update(fs.readFileSync(dbPath)).digest('hex');const before=digest();
    const report=inspectRuntime({dbPath,uploadDir,testPicDir:dir});
    assert.equal(digest(),before);
    assert.equal(report.schema.submission_images,null);
    assert.equal(report.counts.campus_fences,1);
    for(const kind of ['duplicate-submission-link','missing-submission','missing-flower','unapproved-flower-visible'])assert.ok(report.issues.some(i=>i.kind===kind),kind);
    assert.deepEqual(report.media.orphanCandidates,['orphan.jpg']);
    assert.equal(report.media.missing.length,2);
    assert.equal(fs.readdirSync(uploadDir).length,4);
    assert.throws(()=>inspectRuntime({dbPath:path.join(dir,'absent.db')}));
    assert.equal(fs.existsSync(path.join(dir,'absent.db')),false);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
