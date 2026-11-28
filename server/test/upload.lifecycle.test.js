const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {createUploadBudget}=require('../src/services/uploadBudget');

test('upload reservations enforce quota, free space, concurrency and release exactly once',()=>{
  let usage=10,free=100;
  const budget=createUploadBudget({quotaBytes:100,minFreeBytes:5,maxConcurrent:2,usage:()=>usage,free:()=>free});
  const release=budget.acquire(40);assert.throws(()=>budget.acquire(60),/Insufficient/);
  const second=budget.acquire(20);assert.throws(()=>budget.acquire(1),/busy/);
  release();release();assert.equal(budget.reserved,20);second();assert.equal(budget.active,0);
  free=10;assert.throws(()=>budget.acquire(6),/Insufficient/);free=100;usage=99;assert.throws(()=>budget.acquire(2),/Insufficient/);
});

test('database failure removes new gallery assets; concurrent ninth image preserves cap and cover',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'suda-image-failure-'));
  process.env.DB_PATH=':memory:';process.env.UPLOAD_DIR=dir;process.env.AMAP_WEATHER_KEY='';
  const {initDb,getDb}=require('../src/db');initDb({seedDemo:true});const db=getDb();
  const flowers=require('../src/services/flowerService');const imageService=require('../src/services/imageService');
  const sample=path.resolve(__dirname,'fixtures/sample.jpg');
  let seq=0;
  function file(){const filename=`fixture-${++seq}.jpg`;const target=path.join(dir,filename);fs.copyFileSync(sample,target);return {path:target,filename,originalname:filename};}
  try {
    const id=db.prepare('SELECT id FROM flowers LIMIT 1').get().id;
    db.exec("CREATE TRIGGER fail_image BEFORE INSERT ON flower_images BEGIN SELECT RAISE(ABORT,'injected gallery failure'); END");
    await assert.rejects(()=>flowers.addFlowerImage({id,file:file()}),/injected gallery failure/);
    assert.deepEqual(fs.readdirSync(dir),[]);
    db.exec('DROP TRIGGER fail_image');
    const cover='/uploads/legacy-cover.jpg';
    db.prepare('UPDATE flowers SET image_url=? WHERE id=?').run(cover,id);
    await flowers.addFlowerImage({id,file:file()});
    assert.equal(db.prepare('SELECT image_url FROM flowers WHERE id=?').get(id).image_url,cover);
    const initialCount=db.prepare('SELECT COUNT(*) AS n FROM flower_images WHERE flower_id=?').get(id).n;
    for(let n=initialCount;n<8;n++)db.prepare("INSERT INTO flower_images(flower_id,image_url,is_thumbnail,sort_order,created_at) VALUES(?,?,0,?,?)").run(id,`/TestPic/fake-${n}.jpg`,n,new Date().toISOString());
    const results=await Promise.allSettled([flowers.addFlowerImage({id,file:file()}),flowers.addFlowerImage({id,file:file()})]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM flower_images WHERE flower_id=?').get(id).n,9);
    assert.equal(db.prepare('SELECT image_url FROM flowers WHERE id=?').get(id).image_url,cover);
    assert.equal(fs.readdirSync(dir).length,6);
    // A derivative referenced as a cover still protects its complete image family.
    const added=db.prepare("SELECT * FROM flower_images WHERE image_url LIKE '/uploads/%' LIMIT 1").get();
    const other=db.prepare('SELECT id FROM flowers WHERE id!=? LIMIT 1').get(id).id;
    db.prepare('UPDATE flowers SET image_url=? WHERE id=?').run(added.card_url,other);
    await flowers.deleteFlowerImage({id,imageId:added.id});
    assert.equal(fs.readdirSync(dir).length,6);
    const outside=path.join(dir,'outside.jpg');fs.writeFileSync(outside,'keep');
    imageService.cleanupProcessedImage('/TestPic/outside.jpg');imageService.cleanupProcessedImage('/uploads/../outside.jpg');
    assert.equal(fs.readFileSync(outside,'utf8'),'keep');
  } finally {db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
