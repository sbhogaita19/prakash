// Run: node --test test/crypto.test.mjs   (throwaway data only)
import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
import * as C from '../prakash-crypto.js';
const require = createRequire(import.meta.url), hw = require('../vendor/argon2.umd.min.js');
C.setKdf(async (pass, salt, p) => hw.argon2id({ password: pass, salt, parallelism: p.p, iterations: p.t, memorySize: p.m, hashLength: p.len, outputType: 'binary' }));

test('BIP-39 reference vectors: entropy to phrase, and checksum', async () => {
  assert.equal(await C.phraseFromEntropy(new Uint8Array(16)), 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
  assert.equal(await C.phraseFromEntropy(new Uint8Array(16).fill(0x7f)), 'legal winner thank year wave sausage worth useful legal winner thank yellow');
  assert.equal(await C.phraseFromEntropy(new Uint8Array(16).fill(0xff)), 'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong');
});
test('phrase validation: good, wrong word, bad checksum, length, spacing and case', async () => {
  const p = await C.newPhrase(); assert.equal(p.split(' ').length, 12); assert.ok((await C.checkPhrase(p)).ok);
  assert.ok((await C.checkPhrase('  ' + p.toUpperCase().replace(/ /g, '   ') + ' ')).ok);
  assert.equal((await C.checkPhrase('abandon '.repeat(11) + 'abandon')).reason, 'checksum');
  assert.equal((await C.checkPhrase('abandon '.repeat(11) + 'zzzz')).reason, 'word');
  assert.equal((await C.checkPhrase('abandon abandon')).reason, 'length');
});
test('phrases are random', async () => { const s = new Set(); for (let i = 0; i < 20; i++) s.add(await C.newPhrase()); assert.equal(s.size, 20); });
test('Argon2id parameters are the specified ones', () => { assert.deepEqual({ ...C.KDF }, { alg: 'argon2id', v: 19, m: 65536, t: 3, p: 1, len: 32 }); });

test('wrap and unwrap the data key; wrong phrase, other uid, other keyId and tampering all fail', async () => {
  const phrase = await C.newPhrase(), raw = C.newDataKeyBytes(), doc = await C.wrapDataKey(phrase, 'uidA', 'k1', raw);
  assert.equal(doc.v, 1); assert.equal(doc.kdf.m, 65536); assert.equal(doc.kdf.t, 3); assert.equal(C.b64d(doc.kdf.salt).length, 16); assert.equal(C.b64d(doc.iv).length, 12);
  const key = await C.unwrapDataKey(phrase, 'uidA', doc), box = await C.encryptRecord(key, 'uidA', 'r1', 'k1', { a: 1 });
  assert.deepEqual(await C.decryptRecord(key, 'uidA', 'r1', 'k1', box), { a: 1 });
  await assert.rejects(C.unwrapDataKey(await C.newPhrase(), 'uidA', doc), /wrong-phrase/);
  await assert.rejects(C.unwrapDataKey(phrase, 'uidB', doc), /wrong-phrase/);
  await assert.rejects(C.unwrapDataKey(phrase, 'uidA', { ...doc, keyId: 'k2' }), /wrong-phrase/);
  const t = C.b64d(doc.wrapped); t[0] ^= 1; await assert.rejects(C.unwrapDataKey(phrase, 'uidA', { ...doc, wrapped: C.b64e(t) }), /wrong-phrase/);
  assert.equal(key.extractable, false);
});
test('record encryption: fresh IV every time, AAD binds uid, record and key id, tampering fails', async () => {
  const key = await C.importDataKey(C.newDataKeyBytes()), ivs = new Set();
  for (let i = 0; i < 200; i++) ivs.add((await C.encryptRecord(key, 'u', 'r', 'k1', { x: i })).iv); assert.equal(ivs.size, 200);
  const box = await C.encryptRecord(key, 'u', 'r', 'k1', { secret: 'canary-123' });
  assert.ok(!JSON.stringify(box).includes('canary'));
  await assert.rejects(C.decryptRecord(key, 'u2', 'r', 'k1', box), /record-auth/); await assert.rejects(C.decryptRecord(key, 'u', 'r2', 'k1', box), /record-auth/); await assert.rejects(C.decryptRecord(key, 'u', 'r', 'k2', box), /record-auth/);
  const ct = C.b64d(box.ct); ct[3] ^= 1; await assert.rejects(C.decryptRecord(key, 'u', 'r', 'k1', { ...box, ct: C.b64e(ct) }), /record-auth/);
});
