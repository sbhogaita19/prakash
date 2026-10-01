// Copies the shipped web assets into www/ for Capacitor. index.html at the repo root stays the
// single source and is never edited for the native build. Native-only changes are applied to the
// COPY in www/ (see patches below), so the Pages site is unaffected.
import { rmSync, mkdirSync, copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');
const extra = ['prakash-native.js'];
const files = ['index.html', 'manifest.webmanifest', 'prakash-om-favicon.png', 'prakash-om-192.png', 'prakash-om-512.png', 'prakash-favicon.png', 'prakash-icon-192.png', 'prakash-icon-512.png', 'icon.svg'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of files) {
  if (!existsSync(join(root, f))) { console.error('missing ' + f); process.exit(1); }
  copyFileSync(join(root, f), join(out, f));
}
// Native-only patches, applied to the copy in www/. Each must match exactly once or the build fails,
// so an upstream change to index.html cannot silently drop a patch.
const IS_NATIVE = '(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform())';
const patches = [
  // Native adapter script (navigator.share for files, native save). Loaded before the app script.
  ["</head>", '<script src="prakash-native.js"></script>\n</head>'],
  // download(): a blob: anchor download does nothing in a WebView. On native, go through the share sheet.
  ["function download(name, blob) { const a = document.createElement('a');",
   "function download(name, blob) { if (window.__nativeSaveFile) return window.__nativeSaveFile(name, blob); const a = document.createElement('a');"],
  // bk-dl: wait for the save to finish before saying it worked; a cancelled share is not a saved backup.
  ["on('bk-dl', () => { if (!backupReady) return; download(backupReady.name, backupReady.blob); backupDone(); toast('Backup downloaded.'); });",
   "on('bk-dl', () => { if (!backupReady) return; Promise.resolve(download(backupReady.name, backupReady.blob)).then(() => { backupDone(); toast('Backup downloaded.'); }).catch(e => { if (e && e.name === 'AbortError') return; toast('The backup was not saved. Try again.'); }); });"],
  // Service worker: web only. Native updates are binary updates; a cache-first worker would trap old assets.
  ["<script>\nif ('serviceWorker' in navigator) {\n  // A new version takes over",
   "<script>\nif ('serviceWorker' in navigator && !" + IS_NATIVE + ") {\n  // A new version takes over"],
];
let html = readFileSync(join(out, 'index.html'), 'utf8');
for (const [from, to] of patches) {
  const n = html.split(from).length - 1;
  if (n !== 1) { console.error('patch matched ' + n + ' times (expected 1): ' + from.slice(0, 60)); process.exit(1); }
  html = html.replace(from, () => to);
}
writeFileSync(join(out, 'index.html'), html);
// sw.js is deliberately NOT copied: native updates are binary updates, and a cache-first worker
// would trap old assets. index.html registers sw.js only when present/allowed (guard added in a later step).
copyFileSync(join(root, 'native', 'prakash-native.js'), join(out, 'prakash-native.js'));
console.log('www/ built: ' + (files.length + extra.length) + ' files');
