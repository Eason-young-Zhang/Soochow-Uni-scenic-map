const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

test('disk persistence, rollback and dry-run preserve business data', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'suda-lifecycle-'));
  process.env.DB_PATH=path.join(dir,'test.db');
  process.env.UPLOAD_DIR=path.join(dir,'uploads');
  process.env.AMAP_WEATHER_KEY='';
  const {initDb,getDb}=require('../src/db');
  const agent=require('../src/agents/submissionAgent');
  const Database=require('better-sqlite3');
  let db;
  try {
    initDb(); db=getDb();
    const item=await agent.createSubmission({body:{name:'persisted',type:'sakura',month:3,lng:121.5,lat:31.3}});
    db.exec("CREATE TRIGGER fail_approval BEFORE INSERT ON flowers BEGIN SELECT RAISE(ABORT, 'injected failure'); END");
    assert.throws(()=>agent.reviewSubmission({id:item.id,reviewStatus:'approved'}),/injected failure/);
    assert.equal(agent.getSubmissionById({id:item.id}).reviewStatus,'pending');
    db.exec('DROP TRIGGER fail_approval');
    const approved=agent.reviewSubmission({id:item.id,reviewStatus:'approved'});
    db.prepare('UPDATE flowers SET submission_id=NULL WHERE id=?').run(approved.approvedFlowerId);
    db.close(); db=null;
    const run=spawnSync(process.execPath,['src/scripts/reconcileSubmissionFlowerLinks.js'],{cwd:path.resolve(__dirname,'..'),env:process.env,encoding:'utf8'});
    assert.equal(run.status,0,run.stderr);
    assert.equal(JSON.parse(run.stdout).mode,'dry-run');
    const read=new Database(process.env.DB_PATH,{readonly:true});
    assert.equal(read.prepare('SELECT submission_id FROM flowers WHERE id=?').get(approved.approvedFlowerId).submission_id,null);
    assert.equal(read.prepare('SELECT name FROM submissions WHERE id=?').get(item.id).name,'persisted');
    read.close();
    const reopen=spawnSync(process.execPath,['-e',"require('./src/db').initDb(); require('./src/db').getDb().close()"],{cwd:path.resolve(__dirname,'..'),env:process.env,encoding:'utf8'});
    assert.equal(reopen.status,0,reopen.stderr);
    const final=new Database(process.env.DB_PATH,{readonly:true});
    assert.equal(final.prepare('SELECT submission_id FROM flowers WHERE id=?').get(approved.approvedFlowerId).submission_id,null);
    final.close();
  } finally { if(db)db.close();fs.rmSync(dir,{recursive:true,force:true}); }
});
