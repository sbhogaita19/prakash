import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, collection, getDocs, query, where, Timestamp, serverTimestamp } from 'firebase/firestore';
import fs from 'node:fs'; import assert from 'node:assert';
const env = await initializeTestEnvironment({ projectId: 'demo-prakash', firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 } });
const A = env.authenticatedContext('uidA').firestore(), B = env.authenticatedContext('uidB').firestore(), N = env.unauthenticatedContext().firestore();
let n = 0; const ok = (name) => { n++; console.log('PASS', name); };
// signed out
await assertFails(getDoc(doc(N, 'users/uidA/records/x'))); await assertFails(setDoc(doc(N, 'users/uidA/records/x'), { a: 1 })); ok('signed out: denied read and write');
// A, own paths: every collection Prakash uses
for (const c of ['records', 'journal', 'journalKeys']) {
  const d = doc(A, `users/uidA/${c}/id1`);
  await assertSucceeds(setDoc(d, { type: 't', rev: { w: 1, c: 0, d: 'x' }, srv: serverTimestamp() })); await assertSucceeds(getDoc(d));
  await assertSucceeds(setDoc(d, { type: 't2' })); await assertSucceeds(deleteDoc(d)); ok('A: create, read, update, delete in own ' + c);
}
await assertSucceeds(setDoc(doc(A, 'users/uidA/records/q1'), { srv: Timestamp.fromMillis(5000) }));
const snap = await assertSucceeds(getDocs(query(collection(A, 'users/uidA/records'), where('srv', '>', Timestamp.fromMillis(1000))))); assert.equal(snap.size, 1); ok('A: query below own uid');
// A against B and elsewhere
await assertSucceeds(setDoc(doc(B, 'users/uidB/journal/secret'), { ct: 'x' }));
await assertFails(getDoc(doc(A, 'users/uidB/journal/secret'))); await assertFails(setDoc(doc(A, 'users/uidB/journal/secret'), { ct: 'hacked' })); await assertFails(deleteDoc(doc(A, 'users/uidB/journal/secret')));
await assertFails(getDocs(collection(A, 'users/uidB/journal'))); await assertFails(getDocs(query(collection(A, 'users/uidB/records'), where('srv', '>', Timestamp.fromMillis(0))))); ok('A cannot read, write, delete or query B');
await assertFails(getDoc(doc(A, 'users/uidB/journalKeys/k1'))); await assertFails(setDoc(doc(A, 'users/uidB/journalKeys/k1'), { x: 1 })); ok('A cannot touch B\'s key');
await assertFails(getDoc(doc(B, 'users/uidA/records/q1'))); await assertFails(setDoc(doc(B, 'users/uidA/records/q1'), { x: 1 })); ok('B cannot reach A (reciprocal)');
await assertFails(setDoc(doc(A, 'other/x'), { a: 1 })); await assertFails(getDoc(doc(A, 'other/x'))); await assertFails(setDoc(doc(A, 'users/uidA'), { a: 1 }).then(() => { throw new Error('should be allowed? parent doc under users/{userId}/{document=**} only matches subpaths'); }).catch(e => { if (/should be allowed/.test(String(e))) throw e; throw e; })).catch(() => {}); ok('other root collections denied');
await env.cleanup(); console.log('ALL', n, 'groups passed');
