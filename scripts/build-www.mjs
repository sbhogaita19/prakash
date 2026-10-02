// Copies the shipped web assets into www/ for Capacitor. index.html at the repo root stays the
// single source and is never edited for the native build. Native-only changes are applied to the
// COPY in www/ (see patches below), so the Pages site is unaffected.
import { rmSync, mkdirSync, copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');
const extra = ['prakash-native.js', 'prakash-health.js', 'prakash-today.js', 'privacypolicy.html'];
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
  ["</head>", '<script src="prakash-native.js"></script>\n<script src="prakash-health.js"></script>\n<script src="prakash-today.js"></script>\n</head>'],
  // download(): a blob: anchor download does nothing in a WebView. On native, go through the share sheet.
  ["function download(name, blob) { const a = document.createElement('a');",
   "function download(name, blob) { if (window.__nativeSaveFile) return window.__nativeSaveFile(name, blob); const a = document.createElement('a');"],
  // bk-dl: wait for the save to finish before saying it worked; a cancelled share is not a saved backup.
  ["on('bk-dl', () => { if (!backupReady) return; download(backupReady.name, backupReady.blob); backupDone(); toast('Backup downloaded.'); });",
   "on('bk-dl', () => { if (!backupReady) return; Promise.resolve(download(backupReady.name, backupReady.blob)).then(() => { backupDone(); toast('Backup downloaded.'); }).catch(e => { if (e && e.name === 'AbortError') return; toast('The backup was not saved. Try again.'); }); });"],
  // ---- Health (steps only). PH.steps(day, record) = the display adapter: manual first, else imported.
  // Readers that switch to it: the Move ring, the weekly summary, "Steps, day by day", the weekly/monthly report.
  // Energy "out" follows Health Connect first only when that switch is on (PH.energySteps). NOT switched
  // (stay manual-only by design): the Gemini/Ask summary, the quick-add
  // parser, the Activity page and its step sheet, and every target.
  ["const useSteps = (+d.steps || 0) > 0 || !walk;",
   "const es = PH.steps(k, d), useSteps = es.n > 0 || !walk;"],
  ["v: +d.steps || 0, tg: showS() ? p.stepsTarget : null, sub: showS() ? 'of ' + big(p.stepsTarget) + ' steps' : 'steps', empty: 'tap to enter', tap: 'steps-enter' }",
   "v: es.n, tg: showS() ? p.stepsTarget : null, sub: (showS() ? 'of ' + big(p.stepsTarget) + ' steps' : 'steps') + (es.src === 'imported' ? ' · imported' : ''), empty: 'tap to enter', tap: 'steps-enter' }"],
  ["const stepDays = past.filter(x => (peekDay(x.dk) || {}).steps > 0), steps = stepDays.length ? stepDays.reduce((a, x) => a + peekDay(x.dk).steps, 0) / stepDays.length : null;",
   "const stepDays = past.filter(x => PH.steps(x.dk, peekDay(x.dk)).n > 0), steps = stepDays.length ? stepDays.reduce((a, x) => a + PH.steps(x.dk, peekDay(x.dk)).n, 0) / stepDays.length : null;"],
  ["const n = +((peekDay(dk) || {}).steps) || 0; if (!n) return line(dk, 'nothing logged');\n    steps.push(n); return line(dk, big(n));",
   "const es = PH.steps(dk, peekDay(dk)), n = es.n; if (!n) return line(dk, 'nothing logged');\n    steps.push(n); return line(dk, big(n) + (es.src === 'imported' ? ' · imported' : ''));"],
  ["const sd = days.filter(d => +d.steps > 0), sa = sd.length ? sum(sd, d => +d.steps) / sd.length : null,",
   "const sd = past.map(k => PH.steps(k, peekDay(k)).n).filter(n => n > 0), sa = sd.length ? sum(sd, n => n) / sd.length : null,"],
  // Energy estimate: typed steps, unless Health Connect first is on (then the same total as the ring, and the row says so).
  ["const steps = +d.steps || 0, walk = +d.walkMin || 0;\n  if (steps) parts.push(['Steps', kc(steps * kg * 0.0005), big(steps) + ' steps']);",
   "const es = PH.energySteps(k, d), steps = es.n, walk = +d.walkMin || 0;\n  if (steps) parts.push(['Steps', kc(steps * kg * 0.0005), big(steps) + ' steps' + (es.src === 'imported' ? ' \u00b7 from Health Connect' : '')]);"],
  ["steps = +d.steps || 0, walk = +d.walkMin || 0, wm = S.workouts.filter(w => w.date === k)",
   "steps = PH.energySteps(k, d).n, walk = +d.walkMin || 0, wm = S.workouts.filter(w => w.date === k)"],
  // ---- First-run polish (native build) ----
  // Welcome screen: say what the optional fields are for; no doubled brackets ("(optional) (kg)").
  ["${weightFields('su-kg', latestKg(), 'Your weight (optional)')}",
   "${weightFields('su-kg', latestKg(), 'Your weight')}<p class=\"tiny\" style=\"margin:-4px 0 0\">Optional. Only used for the energy estimate, and it stays on this phone.</p>"],
  ['<input class="input" type="time" id="su-wake" value="${esc(p.wake || \'\')}"></div>',
   '<input class="input" type="time" id="su-wake" value="${esc(p.wake || \'\')}"><p class="tiny" style="margin:4px 0 0">Optional. It times the morning and evening cards on Today. Leave it blank and they simply wait.</p></div>'],
  // Inside the installed app the "put it on your Home Screen" prompt is meaningless.
  ["function isInstalled() { try { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } }",
   "function isInstalled() { try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } }"],
  // "One last thing": offer Health setup (only until connected).
  ["!p.extrasDismissed && (notifAsk || geminiAsk || homeAsk) ?", "!p.extrasDismissed && (notifAsk || geminiAsk || homeAsk || PH.healthAsk()) ?"],
  ['    <button class="btn ghost" data-a="extras-later">Not now</button></section>',
   '    ${PH.extrasHealth()}\n    <button class="btn ghost" data-a="extras-later">Not now</button></section>'],
  // ---- Today: what asks for you now comes first; the Energy card folds to a one-line summary ----
  // Default (B): "now" above the rings, as the morning lamp and chai already are. PRAKASH_TODAY=A: "now" under the rings.
  // =OFF: leave Today as it was. Nothing is removed in any variant.
  ...(process.env.PRAKASH_TODAY === 'OFF' ? [] : [["  ${T().lamp ? '' : morningHtml()}\n  ${chaiHtml()}\n  ${ringsHtml(k)}\n  ${quietTodayHtml()}\n  ${closeOfferHtml()}\n  ${nowHtml()}\n  ${mods().food ? energyHtml(k) : ''}\n  ${eveningLineHtml()}\n",
   process.env.PRAKASH_TODAY !== 'A' ? "  ${T().lamp ? '' : morningHtml()}\n  ${chaiHtml()}\n  ${closeOfferHtml()}\n  ${nowHtml()}\n  ${ringsHtml(k)}\n  ${quietTodayHtml()}\n  ${mods().food ? PT.energyFold(k) : ''}\n  ${eveningLineHtml()}\n" : "  ${T().lamp ? '' : morningHtml()}\n  ${chaiHtml()}\n  ${ringsHtml(k)}\n  ${closeOfferHtml()}\n  ${nowHtml()}\n  ${quietTodayHtml()}\n  ${mods().food ? PT.energyFold(k) : ''}\n  ${eveningLineHtml()}\n"]]),
  // ---- Clarity polish (items 2 and 3 of the UX review): plain explanations, and the You tab in groups ----
  // PRAKASH_POLISH=OFF leaves these screens exactly as they were.
  ...(process.env.PRAKASH_POLISH === 'OFF' ? [] : [
    ["<div>${rows.map(r => `<button class=\"navrow\" data-a=\"you\" data-v=\"${r[0]}\"><span>${esc(r[1])}<small>${esc(r[2])}</small></span></button>`).join('')}</div>",
     "${PT.groupRows(rows, esc)}"],
    ["<span class=\"eyebrow\">The Stop \u00b7 ${fmtTime(sp.at)}</span>",
     "<span class=\"eyebrow\">The Stop \u00b7 ${fmtTime(sp.at)}</span>${PT.stopHint()}"],
    ["if (S.todayOnly && S.todayOnly.stop) { delete S.todayOnly.stop;",
     "if (S.todayOnly && S.todayOnly.stop) { PT.stopSeen(); delete S.todayOnly.stop;"],
    ["<p class=\"muted small\">One hour, four stages. Opens the music in Spotify and starts the timer.</p>",
     "<p class=\"muted small\">One hour, four stages: breathing, gazing, gentle movement, lying still. Starts the timer and opens the music in Spotify.</p>"],
    ["<p class=\"muted small\">One hour, four stages: shaking, dancing, stillness, lying down. Opens the music in Spotify and starts the timer.</p>",
     "<p class=\"muted small\">One hour, four stages: shaking, dancing, stillness, lying down. Starts the timer and opens the music in Spotify.</p>"],
    ["The Stop, the anger pause, the bell",
     "Pause signals: the Stop, the anger pause, the bell"],
    ["<div class=\"stack\"><h1>Practice</h1>${practiceNav()}${body}</div>",
     "<div class=\"stack\"><h1>Practice</h1>${practiceNav()}${PT.practiceCaption(view.practice)}${body}</div>"],
  ]),
  // Today: a quiet hint under the rings when Health Connect's total differs from the number you typed.
  ['\n  <div class="rings3-facts">', '\n  ${PH.ringHint(k, d)}\n  <div class="rings3-facts">'],
  // Steps sheet: say where the number came from; offer "use my own" / "use Health Connect's".
  ['<button class="btn primary big" data-a="steps-save">Save</button>',
   '${PH.stepsNote(k, d)}<button class="btn primary big" data-a="steps-save">Save</button>'],
  // You tab: a quiet "Health" row and its screen.
  ["    ['settings', 'Settings', 'What to show, units, Gemini, meditation music'],",
   "    PH.row(),\n    ['settings', 'Settings', 'What to show, units, Gemini, meditation music'],"],
  ["backup: backupHtml, about: aboutHtml }[v]", "backup: backupHtml, health: PH.view, about: aboutHtml }[v]"],
  ["R.you = function () { const v = view.you;",
   "PH.bindApp({ on, render, backBar, esc, big, toast, openSheet, closeSheet, confirmSheet, save, setSteps }); R.you = function () { const v = view.you;"],
  // Spotify: an Android WebView cannot open Chrome's intent:// links, and Capacitor swallows the failure.
  // A plain https://open.spotify.com link is an Android App Link: it opens the Spotify app when installed
  // (verified for open.spotify.com) and falls back to the browser when it is not. Capacitor hands it to the OS.
  ['if (m && /Android/i.test(navigator.userAgent)) { location.href = \'intent://\' + m[1] + \'/\' + m[2] + \'#Intent;scheme=spotify;package=com.spotify.music;S.browser_fallback_url=\' + encodeURIComponent(web) + \';end\'; return; }',
   "if (m && /Android/i.test(navigator.userAgent)) { location.href = web; return; }"],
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
for (const f of extra) copyFileSync(join(root, 'native', f), join(out, f));
console.log('www/ built: ' + (files.length + extra.length) + ' files');
