const crypto = require('node:crypto');

function credentialsEqual(actual, expected) {
  const digest = value => crypto.createHash('sha256').update(String(value)).digest();
  return crypto.timingSafeEqual(digest(actual), digest(expected));
}

function createLoginGuard({ accountMax, ipMax, globalMax, windowMs, lockMs, now = Date.now }) {
  const entries = new Map();
  const key = (scope, value) => `${scope}:${crypto.createHash('sha256').update(String(value)).digest('hex')}`;
  const budgets = (ip, username) => [[key('account', username), accountMax], [key('ip', ip), ipMax], ['global', globalMax]];
  function prune() {
    const time = now();
    for (const [id, entry] of entries) if (time >= Math.max(entry.windowEnd, entry.lockUntil)) entries.delete(id);
  }
  function check(ip, username) {
    prune();
    const time = now();
    const retryUntil = Math.max(0, ...budgets(ip, username).map(([id]) => entries.get(id)?.lockUntil || 0));
    return { blocked: retryUntil > time, retryAfterSec: Math.max(0, Math.ceil((retryUntil-time)/1000)) };
  }
  function failed(ip, username) {
    prune();
    const time = now();
    let failedCount = 0, lockUntil = 0;
    for (const [id, max] of budgets(ip, username)) {
      let entry = entries.get(id);
      if (!entry || time >= entry.windowEnd) entry = { count: 0, windowEnd: time+windowMs, lockUntil: 0 };
      entry.count++;
      if (entry.count >= max) entry.lockUntil = Math.max(entry.windowEnd, time+lockMs);
      entries.set(id, entry);
      failedCount=Math.max(failedCount,entry.count);lockUntil=Math.max(lockUntil,entry.lockUntil);
    }
    return {failedCount,lockUntil};
  }
  // Successful authentication clears only that account's failures; it cannot reset shared attack budgets.
  function succeeded(username) { entries.delete(key('account',username)); }
  return { check, failed, succeeded, prune, get size() {return entries.size;} };
}

function createSessionStore({ ttlMs, maxPerUser=5, now=Date.now }) {
  const entries=new Map();
  function prune() {for(const [id,session] of entries)if(now()>=session.expiresAt)entries.delete(id);}
  function create(username) {
    prune();
    const existing=[...entries].filter(([,session])=>session.username===username);
    while(existing.length>=maxPerUser)entries.delete(existing.shift()[0]);
    const id=crypto.randomBytes(24).toString('hex');
    entries.set(id,{username,createdAt:now(),expiresAt:now()+ttlMs});
    return id;
  }
  function get(id) {const session=entries.get(id);if(session && session.expiresAt<=now()){entries.delete(id);return null;}return session||null;}
  return {create,get,delete:id=>entries.delete(id),prune,get size(){return entries.size;}};
}
module.exports={credentialsEqual,createLoginGuard,createSessionStore};
