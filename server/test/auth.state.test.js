const test=require('node:test');
const assert=require('node:assert/strict');
const {createLoginGuard,createSessionStore,credentialsEqual}=require('../src/authState');

test('login guard limits rotated accounts, distributed attempts and global attacks; expired entries are removed',()=>{
  let time=1000;
  const create=overrides=>createLoginGuard({accountMax:2,ipMax:3,globalMax:5,windowMs:100,lockMs:200,now:()=>time,...overrides});
  const account=create();account.failed('ip1','admin');account.failed('ip2','admin');
  assert.equal(account.check('ip3','admin').blocked,true);
  const ip=create();for(const user of ['a','b','c'])ip.failed('same',user);
  assert.equal(ip.check('same','d').blocked,true);
  const global=create();for(let i=0;i<5;i++)global.failed(`ip${i}`,`user${i}`);
  assert.equal(global.check('new','new').blocked,true);
  assert.equal(global.size,11);
  global.succeeded('user0');assert.equal(global.check('new','new').blocked,true);
  time=1301;
  for(const guard of [account,ip,global]){guard.prune();assert.equal(guard.size,0);assert.equal(guard.check('any','any').blocked,false);}
  const belowThreshold=create();belowThreshold.failed('one','one');time+=101;belowThreshold.prune();assert.equal(belowThreshold.size,0);
});

test('sessions have absolute expiry, bounded count, logout and restart invalidation',()=>{
  let time=1000;
  const store=createSessionStore({ttlMs:100,maxPerUser:2,now:()=>time});
  const one=store.create('admin');time+=10;const two=store.create('admin');const three=store.create('admin');
  assert.equal(store.get(one),null);assert.equal(store.size,2);assert.equal(store.get(two).expiresAt,1110);
  time=1100;assert.ok(store.get(two));time=1110;assert.equal(store.get(two),null);store.prune();assert.equal(store.size,0);
  const next=store.create('admin');store.delete(next);assert.equal(store.get(next),null);
  const restart=createSessionStore({ttlMs:100});assert.equal(restart.get(three),null);
  assert.equal(credentialsEqual('a','a'),true);assert.equal(credentialsEqual('a','b'),false);
});
