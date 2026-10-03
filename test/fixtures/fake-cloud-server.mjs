// TEST ONLY: node test/fixtures/fake-cloud-server.mjs <appDir> <portA> <portB> [portC]
// Serves the app on several ports (so each is its own "device" with its own storage), swaps in the fake auth module and a configured
// firebase-config.js, and keeps one shared fake Firestore with the same rules as firestore.rules (a user only reaches their own uid).
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const [appDir, ...ports] = process.argv.slice(2), fixtures = path.dirname(new URL(import.meta.url).pathname);
const cloud = {}; let clock = 1000; const log = []; globalThis.__log = log;
const col = (uid, store) => (cloud[uid] = cloud[uid] || {})[store] ||= new Map();
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const handler = async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/__cloud/')) {
    let body = ''; for await (const c of req) body += c; const b = body ? JSON.parse(body) : {}, send = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const op = url.pathname.slice(9);
    if (op === 'dump') return send(200, { cloud: Object.fromEntries(Object.entries(cloud).map(([u, s]) => [u, Object.fromEntries(Object.entries(s).map(([k, m]) => [k, [...m]]))])), log });
    if (op === 'reset') { for (const k of Object.keys(cloud)) delete cloud[k]; log.length = 0; return send(200, {}); }
    if (op === 'down') { globalThis.__down = !!b.down; return send(200, {}); }
    if (globalThis.__down) return send(503, { error: 'down', code: 'unavailable' });
    if (op === 'write') { const m = col(b.uid, b.store), cur = m.get(b.id), cmp = (a, c) => (a.w - c.w) || (a.c - c.c) || String(a.d).localeCompare(String(c.d)); log.push({ op, uid: b.uid, store: b.store, id: b.id, doc: b.doc });
      if (cur && (b.doc.rev.w === 0 || cmp(cur.rev, b.doc.rev) > 0)) return send(200, { result: 'stale' }); if (cur && cmp(cur.rev, b.doc.rev) === 0) return send(200, { result: 'same' }); m.set(b.id, { ...b.doc, srv: ++clock }); return send(200, { result: 'written' }); }
    if (op === 'list') return send(200, { docs: [...col(b.uid, b.store)].filter(([, d]) => d.srv > b.since).map(([id, d]) => ({ id, ...d })) });
    if (op === 'keydocs') return send(200, { docs: [...col(b.uid, 'journalKeys')].map(([id, d]) => ({ id, ...d })) });
    if (op === 'createkey') { const m = col(b.uid, 'journalKeys'); if (m.has(b.keyId)) return send(200, { result: 'exists' }); m.set(b.keyId, { ...b.doc, srv: ++clock }); log.push({ op, uid: b.uid, id: b.keyId, doc: b.doc }); return send(200, { result: 'created' }); }
    return send(404, { error: 'no' });
  }
  let p = url.pathname === '/' ? '/index.html' : url.pathname, file = path.join(appDir, p);
  if (p === '/prakash-auth.js') file = path.join(fixtures, 'fake-auth.js'); if (p === '/firebase-config.js') file = path.join(fixtures, 'fake-config.js');
  if (!file.startsWith(appDir) && !file.startsWith(fixtures)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (e, d) => { if (e) { res.writeHead(404); return res.end('no'); } res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(d); });
};
for (const port of ports) http.createServer(handler).listen(+port, () => console.log('listening ' + port));
