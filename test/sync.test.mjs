// Run: node --test test/sync.test.mjs   (fake cloud, throwaway data)
import test from 'node:test'; import assert from 'node:assert/strict';
import { createEngine, cmpRev, hlcNext, hlcSee, classify } from '../prakash-sync.js';
import * as C from '../prakash-crypto.js';

function makeCloud() {
  const docs = { records: new Map(), journal: new Map() }, subs = []; let clock = 1000;
  const notify = (store, id) => subs.filter(s => s.store === store).forEach(s => { const d = docs[store].get(id); if (d.srv > s.since) s.cb([{ id, ...d }]); });
  return {
    docs, down: false, quota: false,
    io() {
      const me = this;
      return {
        async write(store, id, doc) { if (me.down) throw Object.assign(Error('unavailable'), { code: 'unavailable' }); if (me.quota) throw Object.assign(Error('q'), { code: 'resource-exhausted' });
          const cur = docs[store].get(id); if (cur && (doc.rev.w === 0 || cmpRev(cur.rev, doc.rev) > 0)) return 'stale'; if (cur && cmpRev(cur.rev, doc.rev) === 0) return 'same';
          docs[store].set(id, { ...doc, srv: ++clock }); notify(store, id); return 'written'; },
        listen(store, since, cb) { const s = { store, since, cb }; subs.push(s); const all = [...docs[store]].filter(([, d]) => d.srv > since).map(([id, d]) => ({ id, ...d })); if (all.length) setTimeout(() => cb(all), 0); return () => subs.splice(subs.indexOf(s), 1); }
      };
    }
  };
}
async function device(cloud, name, o = {}) {
  const rec = new Map(), jr = new Map(), mem = {}, key = o.key === undefined ? await C.importDataKey(C.newDataKeyBytes()) : o.key;
  const enc = { k: key, ready() { return this.k ? { keyId: 'k1' } : null; }, seal: (id, obj) => C.encryptRecord(enc.k, 'u1', id, 'k1', obj), open: (id, kid, box) => C.decryptRecord(enc.k, 'u1', id, kid, box) };
  if (o.sharedKey) enc.k = o.sharedKey;
  let now = o.now || 5000; const adapter = { plainReady: () => true, journalReady: () => true, plain: () => rec, journal: () => jr, after() {},
    applyPlain: (id, v) => v ? rec.set(id, v) : rec.delete(id), applyJournal: (id, v) => v ? jr.set(id, v) : jr.delete(id) };
  const eng = createEngine({ uid: 'u1', deviceId: name, now: () => now, io: cloud.io(), adapter, enc, state: { load: () => mem.s, save: s => { mem.s = JSON.parse(JSON.stringify(s)); } }, queue: { load: () => mem.q, save: q => { mem.q = JSON.parse(JSON.stringify(q)); } } });
  return { rec, jr, eng, enc, adapter, tick: n => { now += n; }, mem };
}
const wait = ms => new Promise(r => setTimeout(r, ms));

test('revision order and the logical clock', () => {
  assert.ok(cmpRev({ w: 2, c: 0, d: 'a' }, { w: 1, c: 9, d: 'z' }) > 0); assert.ok(cmpRev({ w: 1, c: 2, d: 'a' }, { w: 1, c: 1, d: 'z' }) > 0); assert.ok(cmpRev({ w: 1, c: 1, d: 'b' }, { w: 1, c: 1, d: 'a' }) > 0);
  assert.deepEqual(hlcNext({ w: 5, c: 3 }, 5), { w: 5, c: 4 }); assert.deepEqual(hlcNext({ w: 5, c: 3 }, 9), { w: 9, c: 0 });
  assert.ok(hlcSee({ w: 5, c: 0 }, { w: 50, c: 2 }, 6).w === 50);
  assert.equal(classify({ code: 'permission-denied' }), 'rules'); assert.equal(classify({ code: 'resource-exhausted' }), 'quota'); assert.equal(classify({ code: 'unavailable' }), 'network');
});

test('two devices: records go both ways; different records both survive', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'A'), B = await device(cloud, 'B');
  A.rec.set('day:2026-10-01', { type: 'day', obj: { steps: 100 } }); await A.eng.start(); await A.eng.scan(); await A.eng.flush();
  await B.eng.start(); await wait(20); assert.deepEqual(B.rec.get('day:2026-10-01').obj, { steps: 100 });
  A.rec.set('day:2026-10-02', { type: 'day', obj: { steps: 5 } }); B.rec.set('weight:w1', { type: 'weight', obj: { kg: 70 } });
  await Promise.all([A.eng.scan(), B.eng.scan()]); await Promise.all([A.eng.flush(), B.eng.flush()]); await wait(20);
  assert.ok(A.rec.has('weight:w1') && B.rec.has('day:2026-10-02')); assert.equal(cloud.docs.records.size, 3);
});

test('offline: the queue is kept, saved locally, and sent after reconnect, once acknowledged', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'A'); await A.eng.start();
  cloud.down = true; A.rec.set('weight:w1', { type: 'weight', obj: { kg: 70 } }); await A.eng.scan(); await A.eng.flush();
  assert.equal(cloud.docs.records.size, 0); assert.equal(A.eng.status().pending, 1); assert.ok(['offline', 'idle'].includes(A.eng.status().state));
  assert.notEqual(A.eng.status().lastSync, 123);
  cloud.down = false; A.eng.online(); await wait(30); await A.eng.flush();
  assert.equal(cloud.docs.records.size, 1); assert.equal(A.eng.status().pending, 0);
});

test('same record edited on two devices: the higher revision wins, deterministically, on both', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'A', { now: 1000 }), B = await device(cloud, 'B', { now: 2000 });
  A.rec.set('weight:w1', { type: 'weight', obj: { kg: 1 } }); await A.eng.start(); await A.eng.scan(); await A.eng.flush(); await B.eng.start(); await wait(20);
  cloud.down = true; A.tick(100); B.tick(500);
  A.rec.set('weight:w1', { type: 'weight', obj: { kg: 2 } }); B.rec.set('weight:w1', { type: 'weight', obj: { kg: 3 } });
  await A.eng.scan(); await B.eng.scan(); cloud.down = false; await A.eng.flush(); await B.eng.flush(); await wait(30); await A.eng.flush();
  assert.equal(A.rec.get('weight:w1').obj.kg, 3); assert.equal(B.rec.get('weight:w1').obj.kg, 3);
});

test('a delete is a tombstone: it does not come back from a device that was offline', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'A', { now: 1000 }), B = await device(cloud, 'B', { now: 1000 });
  A.rec.set('moment:m1', { type: 'moment', obj: { text: 'x' } }); await A.eng.start(); await A.eng.scan(); await A.eng.flush(); await B.eng.start(); await wait(20); assert.ok(B.jr.size === 0);
  A.rec.delete('moment:m1'); A.tick(10); await A.eng.scan(); await A.eng.flush(); await wait(30);
  assert.equal(B.rec.has('moment:m1'), false); await B.eng.scan(); await B.eng.flush(); assert.equal(B.rec.has('moment:m1'), false); assert.equal(cloud.docs.records.get('moment:m1').deleted, true);
});

test('journal: only ciphertext reaches the cloud; another device with the key reads it; a device without the key holds it back', async () => {
  const cloud = makeCloud(), shared = await C.importDataKey(C.newDataKeyBytes());
  const A = await device(cloud, 'A', { key: shared }), B = await device(cloud, 'B', { key: shared }), L = await device(cloud, 'L', { key: null });
  A.jr.set('entry:e1', { type: 'entry', obj: { direct: 'CANARY-journal-text-123', tags: ['Om'] } });
  await A.eng.start(); await A.eng.scan(); await A.eng.flush();
  const wire = JSON.stringify([...cloud.docs.journal]); assert.ok(!wire.includes('CANARY')); assert.ok(!wire.includes('journal-text')); assert.ok(!JSON.stringify([...cloud.docs.records]).includes('CANARY'));
  await B.eng.start(); await wait(30); assert.equal(B.jr.get('entry:e1').obj.direct, 'CANARY-journal-text-123');
  await L.eng.start(); await wait(30); assert.equal(L.jr.size, 0);   // no key: nothing opened, nothing overwritten
});

test('journal: a device that was locked reads the held records after unlock', async () => {
  const cloud = makeCloud(), shared = await C.importDataKey(C.newDataKeyBytes()), A = await device(cloud, 'A', { key: shared }), L = await device(cloud, 'L', { key: shared });
  A.jr.set('entry:e1', { type: 'entry', obj: { direct: 'hello' } }); await A.eng.start(); await A.eng.scan(); await A.eng.flush();
  L.enc.k = null; await L.eng.start(); await wait(20); assert.equal(L.jr.size, 0); L.enc.k = shared; await L.eng.unlocked(); await wait(30); assert.equal(L.jr.get('entry:e1').obj.direct, 'hello');
});

test('a wrong key never overwrites the cloud: a failed decrypt leaves records alone', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'A'), W = await device(cloud, 'W');   // different random keys
  A.jr.set('entry:e1', { type: 'entry', obj: { direct: 'secret' } }); await A.eng.start(); await A.eng.scan(); await A.eng.flush();
  const before = JSON.stringify(cloud.docs.journal.get('entry:e1')); await W.eng.start(); await wait(30); await W.eng.scan(); await W.eng.flush();
  assert.equal(W.jr.size, 0); assert.equal(JSON.stringify(cloud.docs.journal.get('entry:e1')), before); assert.equal(W.eng.status().error.kind, 'decrypt');
});

test('first sync: a record that differs on the phone loses to the cloud version, and the phone copy is kept aside', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'A', { now: 9000 }), B = await device(cloud, 'B', { now: 1 });
  A.rec.set('day:d1', { type: 'day', obj: { steps: 111 } }); A.rec.set('day:d2', { type: 'day', obj: { steps: 5 } }); await A.eng.start(); await A.eng.scan(); await A.eng.flush();
  B.rec.set('day:d1', { type: 'day', obj: { steps: 999 } }); B.rec.set('day:d3', { type: 'day', obj: { steps: 7 } });   // B's own earlier data
  await B.eng.start({ adopt: true }); await wait(40); await B.eng.flush(); await wait(20);
  assert.equal(B.rec.get('day:d1').obj.steps, 111); assert.ok(B.rec.has('day:d2')); assert.ok(cloud.docs.records.has('day:d3'));
  assert.ok(B.eng.lost().some(l => l.key === 'records:day:d1' && l.json.includes('999')));
});

test('quota or denied rules stop sending but keep every queued change', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'A'); await A.eng.start(); cloud.quota = true;
  A.rec.set('weight:w1', { type: 'weight', obj: { kg: 70 } }); await A.eng.scan(); await A.eng.flush();
  assert.equal(A.eng.status().state, 'error'); assert.equal(A.eng.status().error.kind, 'quota'); assert.equal(A.eng.status().pending, 1); assert.ok(A.rec.has('weight:w1'));
  cloud.quota = false; A.eng.retry(); await wait(20); await A.eng.flush(); assert.equal(cloud.docs.records.size, 1);
});

test('an oversized record is refused safely, never truncated', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'A'); await A.eng.start();
  A.rec.set('day:big', { type: 'day', obj: { x: 'a'.repeat(950000) } }); await A.eng.scan(); await A.eng.flush();
  assert.equal(cloud.docs.records.size, 0); assert.equal(A.eng.status().error.kind, 'toolarge'); assert.ok(A.rec.has('day:big'));
});

test('a mass delete is never sent silently', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'A'); for (let i = 0; i < 30; i++) A.rec.set('day:' + i, { type: 'day', obj: { i } });
  await A.eng.start(); await A.eng.scan(); await A.eng.flush(); A.rec.clear(); await A.eng.scan(); await A.eng.flush();
  assert.equal(A.eng.status().error.kind, 'massdelete'); assert.equal([...cloud.docs.records.values()].filter(d => d.deleted).length, 0);
});

test('an empty remote answer is never read as a wipe', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'A'); A.rec.set('weight:w1', { type: 'weight', obj: { kg: 1 } }); await A.eng.start(); await A.eng.scan(); await A.eng.flush();
  const B = await device(cloud, 'B'); B.rec.set('weight:w1', A.rec.get('weight:w1')); await B.eng.start(); await wait(20);
  cloud.docs.records.clear(); await B.eng.scan(); assert.ok(B.rec.has('weight:w1'));
});

test('changes made while sync was not running are sent when it starts', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'A'); A.rec.set('weight:w1', { type: 'weight', obj: { kg: 70 } });
  await A.eng.start(); await A.eng.flush(); assert.equal(cloud.docs.records.size, 1);
});

test('two devices that both start by adopting: the first one up stays, the second gives way and keeps its copy aside', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'zzz'), B = await device(cloud, 'aaa');   // B sorts before A: the old tie-break would have let it win
  A.rec.set('profile', { type: 'profile', obj: { kcal: 1700 } }); await A.eng.start({ adopt: true }); await A.eng.flush();
  B.rec.set('profile', { type: 'profile', obj: { kcal: 9999 } }); B.rec.set('day:own', { type: 'day', obj: { s: 1 } });
  await B.eng.start({ adopt: true }); await wait(40); await B.eng.flush(); await wait(20);
  assert.equal(cloud.docs.records.get('profile').json, JSON.stringify({ kcal: 1700 })); assert.equal(B.rec.get('profile').obj.kcal, 1700);
  assert.ok(B.eng.lost().some(l => l.key === 'records:profile' && l.json.includes('9999'))); assert.ok(cloud.docs.records.has('day:own'));
});
test('a placeholder never overwrites an existing cloud record, even one that sorts lower', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'aaa', { now: 10 }); A.rec.set('profile', { type: 'profile', obj: { v: 1 } }); await A.eng.start(); await A.eng.flush();
  const before = JSON.stringify(cloud.docs.records.get('profile'));
  const B = await device(cloud, 'zzz'); B.rec.set('profile', { type: 'profile', obj: { v: 2 } }); await B.eng.start({ adopt: true }); await B.eng.flush(); await wait(20);
  assert.equal(JSON.stringify(cloud.docs.records.get('profile')), before);
});
test('re-sending the same change after a lost acknowledgement is harmless and ends as synced', async () => {
  const cloud = makeCloud(), A = await device(cloud, 'A'); A.rec.set('weight:w1', { type: 'weight', obj: { kg: 1 } }); await A.eng.start(); await A.eng.flush();
  const doc = cloud.docs.records.get('weight:w1'); assert.equal(await cloud.io().write('records', 'weight:w1', { ...doc }), 'same');
});
