/* TEST ONLY. Stands in for prakash-auth.js: a fake Google sign-in and a fake Firestore that lives in test/fixtures/fake-cloud-server.mjs.
   Same exports as the real module. Never shipped. */
const U = () => { try { return JSON.parse(localStorage.getItem('fake-user') || 'null'); } catch (e) { return null; } };
let listeners = [], ready = false;
export async function configState() { return { ok: true, config: {} }; }
export async function warm() { ready = true; return {}; }
export const ready_ = () => ready;
export { ready_ as ready };
export function onUser(cb) { listeners.push(cb); setTimeout(() => cb(U()), 0); return () => { listeners = listeners.filter(x => x !== cb); }; }
export function currentUser() { return U(); }
export function signIn() { const q = new URLSearchParams(location.search), who = (localStorage.getItem('fake-who') || q.get('who') || 'A'); const u = { uid: 'uid' + who, email: 'user' + who + '@example.test' }; localStorage.setItem('fake-user', JSON.stringify(u)); listeners.forEach(f => f(u)); return Promise.resolve({ user: u }); }
export async function signOutUser() { localStorage.removeItem('fake-user'); listeners.forEach(f => f(null)); }
export const persistenceOk = () => true;
const api = (path, body) => fetch('/__cloud/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async r => { const j = await r.json(); if (!r.ok) throw Object.assign(Error(j.error || 'x'), { code: j.code || 'unavailable' }); return j; });
export function makeIo(uid) {
  return {
    write: (store, id, doc) => api('write', { uid, store, id, doc }).then(j => j.result),
    listen(store, since, cb, onErr) {
      let stop = false, cursor = Math.max(0, since - 60000);
      const tick = async () => { if (stop) return; try { const j = await api('list', { uid, store, since: cursor }); if (j.docs.length) { cursor = Math.max(cursor, ...j.docs.map(d => d.srv)) - 1; cb(j.docs); } } catch (e) { onErr && onErr(e); } setTimeout(tick, 400); };
      setTimeout(tick, 0); return () => { stop = true; };
    },
    keyDocs: () => api('keydocs', { uid }).then(j => j.docs),
    createKeyOnce: (keyId, doc) => api('createkey', { uid, keyId, doc }).then(j => j.result)
  };
}
export function plainError(e) { return { text: 'Sign-in did not work this time.' }; }
