/* Prakash native health module (Android Health Connect, READ-ONLY, STEPS ONLY).
   Loaded only in the Capacitor build. Never writes to Health Connect, never reads anything but steps,
   never sends data anywhere. Sleep is deliberately not requested: this phone has no sleep source, so
   sleep stays a manual entry.

   Storage: a separate sidecar key, `prakash-health-v1`. The app's saved days (`sadhana-v1`) are never
   modified by a sync. An imported number is only shown when no manual value exists for that day.
   It is copied into a saved day only if you press "Use this".

   Pure helpers (dates, aggregation, precedence) are exported for Node unit tests (test/health.test.mjs). */
(function (root) {
  'use strict';
  var KEY = 'prakash-health-v1', WINDOW_DAYS = 7, SRC = 'Health Connect aggregate', MIN_GAP_MS = 90 * 1000;

  /* ============ pure helpers ============ */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function keyOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseKey(k) { var p = String(k).split('-'); return { y: +p[0], m: +p[1], d: +p[2] }; }
  // Local calendar day [start, end): midnight to the next local midnight. 23, 24 or 25 hours long.
  function dayBounds(k) { var p = parseKey(k); return { start: new Date(p.y, p.m - 1, p.d, 0, 0, 0, 0), end: new Date(p.y, p.m - 1, p.d + 1, 0, 0, 0, 0) }; }
  function addDays(k, n) { var p = parseKey(k); return keyOf(new Date(p.y, p.m - 1, p.d + n, 12, 0, 0, 0)); }   // noon avoids DST edges
  function windowKeys(todayK, n) { var out = []; for (var i = n - 1; i >= 0; i--) out.push(addDays(todayK, -i)); return out; }

  // Total for ONE local day from queryAggregated samples. Returns null when there are no records
  // (no bucket = no data, which is not a zero). Throws if a bucket falls outside the requested day.
  function sumDay(samples, bounds) {
    if (!samples || !samples.length) return null;
    var total = 0, got = false, s = bounds.start.getTime() - 1000;
    for (var i = 0; i < samples.length; i++) {
      var x = samples[i], v = x && (typeof x.value === 'number' ? x.value : x.values && x.values.sum);
      if (typeof v !== 'number' || !isFinite(v) || v < 0) continue;
      var a = Date.parse(x.startDate);
      if (isFinite(a) && a < s) throw new Error('bucket starts before the day');
      total += v; got = true;
    }
    return got ? Math.round(total) : null;
  }

  // Manual first. `isLogged` is the app's own stepsLogged(): an explicit entry (even 0) or steps > 0.
  // A bare 0 (steps 0, no stepsSet) is the app's own "not logged" default, so an import may show for it (display only).
  // `preferHc` ("Health Connect first", off by default): Health Connect's total is shown for the day even when you
  // typed one. Your typed number is untouched and is what energy, targets and Gemini keep using.
  function pick(day, imp, enabled, hidden, isLogged, preferHc) {
    var d = day || {}, logged = isLogged ? isLogged(d) : (+d.steps > 0);
    if (preferHc && enabled && !hidden && imp && imp.n > 0) return { n: imp.n, src: 'imported', typed: logged ? (+d.steps || 0) : 0, preferred: true };
    if (logged) return { n: +d.steps || 0, src: 'manual' };
    // A new day record starts as steps:0 with no stepsSet (emptyDay()); the app itself calls that "not logged" (stepsLogged).
    // So it is NOT a typed zero: show the import. The saved day is never modified.
    if (enabled && !hidden && imp && imp.n > 0) return { n: imp.n, src: 'imported' };
    return { n: +d.steps || 0, src: null, offer: imp && imp.n > 0 ? imp.n : 0 };
  }

  // Today-only hint under the rings: Health Connect's total differs from the number you typed.
  // Returns the imported number to offer, or 0 for no hint. Never when switched to "keep mine" for that day.
  function hintFor(day, imp, enabled, hidden, isLogged, isToday, preferHc) {
    if (preferHc) return 0;                      // Health Connect is already the one shown
    if (!isToday || !enabled || hidden || !imp || !(imp.n > 0)) return 0;
    var d = day || {}, logged = isLogged ? isLogged(d) : (+d.steps > 0);
    if (!logged) return 0;                       // nothing typed: the imported number is already the one shown
    return (+d.steps || 0) === imp.n ? 0 : imp.n;
  }

  // Steps for the energy ESTIMATE. Typed steps only, unless "Health Connect first" is on: then the same total the
  // ring shows. (Targets, food budgets and the Gemini summary never use this; they stay on typed steps.)
  function energySteps(day, imp, enabled, hidden, isLogged, preferHc) {
    var d = day || {};
    if (!(preferHc && enabled)) return { n: +d.steps || 0, src: (+d.steps > 0) ? 'manual' : null };
    var r = pick(d, imp, enabled, hidden, isLogged, true);
    return { n: r.n, src: r.src };
  }

  // A new connection starts with "Health Connect first" ON (one clear rule instead of a question each day).
  // An existing choice (true or false) is never changed.
  function initPrefer(store) { if (typeof store.preferHc !== 'boolean') store.preferHc = true; return store; }

  var pure = { initPrefer: initPrefer, energySteps: energySteps, hintFor: hintFor, keyOf: keyOf, dayBounds: dayBounds, addDays: addDays, windowKeys: windowKeys, sumDay: sumDay, pick: pick, WINDOW_DAYS: WINDOW_DAYS };
  if (typeof module !== 'undefined' && module.exports) { module.exports = pure; return; }

  /* ============ native runtime ============ */
  var C = root.Capacitor;
  if (!(C && C.isNativePlatform && C.isNativePlatform())) return;
  var ctx = null, syncing = null;

  function blank() { return { v: 1, enabled: false, steps: {}, hidden: {}, status: 'off', lastOk: null, lastAttempt: null, lastError: null, window: WINDOW_DAYS }; }
  function load() { try { var s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.v === 1) { s.steps = s.steps || {}; s.hidden = s.hidden || {}; return s; } } catch (e) {} return blank(); }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  function H() { return C.Plugins && C.Plugins.Health; }
  function nowIso() { return new Date().toISOString(); }
  function todayKey() { return keyOf(new Date()); }

  var PH = root.PH = {
    native: true,
    steps: function (k, d) {
      var s = load();
      return pick(d, s.steps[k], s.enabled, s.hidden[k], typeof root.stepsLogged === 'function' ? root.stepsLogged : null, s.preferHc);
    }
  };

  /* ---- sync ---- */
  async function runSync(force) {
    var s = load(); if (!s.enabled) return;
    if (!force && s.lastAttempt && Date.now() - Date.parse(s.lastAttempt) < MIN_GAP_MS) return;
    s.lastAttempt = nowIso(); s.status = 'syncing'; save(s);
    var h = H(); var fail = function (status, msg) { var t = load(); t.status = status; t.lastError = msg || null; save(t); };
    if (!h) return fail('unavailable', 'Health access is not part of this build.');
    try {
      var av = await h.isAvailable();
      if (!av || !av.available) return fail('unavailable', 'Health Connect is not available or needs an update.');
      // Permission is checked before every read; a sync never prompts.
      var au = await h.checkAuthorization({ read: ['steps'], write: [] });
      if (!au || (au.readAuthorized || []).indexOf('steps') < 0) return fail('needs-permission', null);
      var keys = windowKeys(todayKey(), WINDOW_DAYS), results = {};
      for (var i = 0; i < keys.length; i++) {
        var b = dayBounds(keys[i]);
        // One request per explicit local day. The 7-day slicer makes the whole 23/24/25-hour day a single bucket.
        var r = await h.queryAggregated({ dataType: 'steps', startDate: b.start.toISOString(), endDate: b.end.toISOString(), bucket: 'week', aggregation: 'sum' });
        results[keys[i]] = sumDay(r && r.samples, b);
      }
      // Only after every day read successfully do we touch the cache; a failed attempt is never saved as a success.
      var t = load();
      Object.keys(results).forEach(function (k) { if (results[k] != null && results[k] > 0) t.steps[k] = { n: results[k], at: nowIso(), src: SRC }; });
      Object.keys(t.steps).forEach(function (k) { if (k < addDays(todayKey(), -90)) delete t.steps[k]; });   // keep the sidecar small
      t.status = 'ok'; t.lastOk = nowIso(); t.lastError = null; save(t);
    } catch (e) { fail('error', 'The last read did not finish. Your own numbers are untouched.'); }
  }
  function sync(force) {
    if (syncing) return syncing;
    syncing = runSync(force).catch(function () {}).then(function () { syncing = null; refresh(); });
    return syncing;
  }
  function refresh() {
    try {
      if (!ctx) return;
      var ae = document.activeElement, typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
      if (typing || document.querySelector('.sheet-back') || document.querySelector('.focus-mode') || (typeof root.stopBusy === 'function' && root.stopBusy())) return;
      ctx.render();
    } catch (e) {}
  }

  /* ---- permission ---- */
  async function connect() {
    var h = H(), s = load();
    if (!h) return;
    try {
      var av = await h.isAvailable();
      if (!av || !av.available) { s.enabled = true; initPrefer(s); s.status = 'unavailable'; s.lastError = 'Health Connect is not available or needs an update.'; save(s); return; }
      var au = await h.requestAuthorization({ read: ['steps'], write: [] });
      s.enabled = true; initPrefer(s); save(s);
      if (!au || (au.readAuthorized || []).indexOf('steps') < 0) { s = load(); s.status = 'needs-permission'; save(s); return; }
    } catch (e) { s.enabled = true; s.status = 'error'; s.lastError = 'The permission request did not finish.'; save(s); return; }
    await sync(true);
  }

  /* ---- settings view ---- */
  function when(iso) { if (!iso) return ''; var d = new Date(iso), t = todayKey(), k = keyOf(d); return (k === t ? 'today ' : k + ' ') + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function statusLines(s) {
    var e = ctx.esc;
    if (!s.enabled) return '<p class="muted small">Off. Steps are whatever you enter.</p>';
    var lines = [];
    if (s.status === 'syncing') lines.push('Reading…');
    else if (s.status === 'ok') lines.push('Last synced ' + when(s.lastOk) + '. Source: ' + SRC + '.');
    else if (s.status === 'needs-permission') lines.push('Prakash does not have permission to read steps. Nothing is being imported.');
    else if (s.status === 'unavailable') lines.push(e(s.lastError || 'Health Connect is not available on this phone.'));
    else if (s.status === 'error') lines.push(e(s.lastError || 'The last read did not finish.') + (s.lastOk ? ' Last good read: ' + when(s.lastOk) + '.' : ''));
    if (s.status === 'ok' && s.lastOk && Date.now() - Date.parse(s.lastOk) > 36 * 3600e3) lines.push('These numbers may be out of date. Open Sync now.');
    return lines.map(function (l) { return '<p class="small">' + l + '</p>'; }).join('');
  }
  function viewHtml() {
    var s = load(), e = ctx.esc;
    var ctl = !s.enabled
      ? '<button class="btn primary big" data-a="health-connect">Connect health</button>'
      : '<div class="btns"><button class="btn" data-a="health-sync">Sync now</button><button class="btn" data-a="health-disconnect">Disconnect health</button></div>' + (s.status === 'needs-permission' ? '<button class="btn" data-a="health-connect">Allow reading steps</button>' : '');
    var days = Object.keys(s.steps).length;
    return '<div class="stack">' + ctx.backBar('You', 'you-home') + '<h1>Health</h1>' +
      '<p class="muted small">Reads your step count from Health Connect on this phone, when you open Prakash. Read only: Prakash never writes to Health Connect and never sends this anywhere.' + (s.enabled ? '' : ' When you connect, Health Connect\u2019s steps are shown for each day. You can switch that off any time, and your own numbers are never changed.') + '</p>' +
      '<section class="card stack">' + ctl + statusLines(s) + '</section>' +
      (s.enabled ? '<section class="card stack"><h2>Health Connect first</h2>' +
        '<p class="small">' + (s.preferHc ? 'On. The rings and reports show Health Connect\u2019s total for each day. A number you type is kept, and only shows when Health Connect has none.' : 'Off. A number you type always shows; Health Connect fills days you left empty.') + '</p>' +
        '<p class="small tiny">' + (s.preferHc ? 'With this on, the energy estimate also uses Health Connect\u2019s steps (the row says so). Food targets are unchanged, and Gemini still sees only the steps you typed.' : 'With this off, the energy estimate, targets and Gemini use only the steps you typed.') + '</p>' +
        '<button class="btn" data-a="health-prefer">' + (s.preferHc ? 'Turn off Health Connect first' : 'Turn on Health Connect first') + '</button></section>' : '') +
      '<section class="card stack"><h2>What this does</h2>' +
      '<p class="small">Steps only, for the last week, as a daily total. A sync never changes a day you entered. By default your own number comes first; with Health Connect first switched on, Health Connect\u2019s total is shown instead and your own number is kept. Imported days are marked “imported”, and you can switch any day back to your own number in the Steps screen.</p>' +
      '<p class="small">Sleep stays manual. This phone has no sleep source, so Prakash does not ask for sleep.</p>' +
      '<p class="small">Anything sent to Gemini uses only the steps you typed. Targets and food budgets never use imported steps.</p>' +
      '<p class="small">Imported steps are a copy kept on this phone. They are not part of backups; they refill from Health Connect.</p></section>' +
      '<section class="card stack"><h2>Your control</h2>' +
      '<p class="small">Disconnect stops future reads. To remove the permission itself: Android Settings, Health Connect, App permissions, Prakash.</p>' +
      '<div class="btns"><button class="btn" data-a="health-clear">Clear imported steps' + (days ? ' (' + days + ' days)' : '') + '</button><button class="btn" data-a="health-privacy">Privacy</button></div></section></div>';
  }

  /* ---- Steps sheet: show where the number came from, and let you switch ---- */
  PH.stepsNote = function (k, d) {
    if (!ctx) return '';
    var s = load(), e = ctx.esc, pk = pick(d, s.steps[k], s.enabled, s.hidden[k], typeof root.stepsLogged === 'function' ? root.stepsLogged : null, s.preferHc);
    if (!s.enabled) return '';
    var imp = s.steps[k], out = '';
    if (pk.src === 'imported' && pk.preferred) {
      out = '<p class="small"><strong>' + ctx.big(pk.n) + ' steps</strong> from Health Connect' + (imp && imp.at ? ' (' + when(imp.at) + ')' : '') + ', because Health Connect first is on.' +
        (pk.typed ? ' Your own number, ' + ctx.big(pk.typed) + ', is kept and used for energy.' : ' Anything you type is kept and used for energy.') + '</p>' +
        '<button class="btn" data-a="health-hide" data-k="' + e(k) + '">Show my own number for this day</button>';
    } else if (pk.src === 'imported') {
      out = '<p class="small"><strong>' + ctx.big(pk.n) + ' steps</strong>, imported from Health Connect' + (imp && imp.at ? ' (' + when(imp.at) + ')' : '') + '. Type your own number below, or:</p>' +
        '<button class="btn" data-a="health-hide" data-k="' + e(k) + '">Use my own number for this day</button>';
    } else if (pk.src === 'manual' && imp && imp.n > 0 && imp.n !== pk.n) {
      out = '<p class="small tiny">Health Connect has ' + ctx.big(imp.n) + ' for this day. Yours is shown.</p><button class="btn" data-a="health-adopt" data-k="' + e(k) + '" data-n="' + imp.n + '">Use ' + ctx.big(imp.n) + ' instead</button>';
    } else if (pk.offer > 0) {
      out = '<p class="small tiny">Health Connect has ' + ctx.big(pk.offer) + ' for this day.</p><button class="btn" data-a="health-adopt" data-k="' + e(k) + '" data-n="' + pk.offer + '">Use ' + ctx.big(pk.offer) + '</button>';
    }
    return out ? '<div class="stack" style="gap:8px">' + out + '</div>' : '';
  };

  PH.ringHint = function (k, d) {
    if (!ctx) return '';
    var s = load(), n = hintFor(d, s.steps[k], s.enabled, s.hidden[k], typeof root.stepsLogged === 'function' ? root.stepsLogged : null, k === todayKey(), s.preferHc);
    if (!n) return '';
    var e = ctx.esc;
    return '<div style="margin:6px 0 0;text-align:center"><p class="tiny" style="margin:0">Health Connect has ' + ctx.big(n) + ' steps today.</p>' +
      '<div style="display:flex;justify-content:center;gap:20px">' +
      '<button class="link" style="min-height:44px;padding:0 8px" data-a="health-adopt" data-k="' + e(k) + '" data-n="' + n + '">Use that</button>' +
      '<button class="link" style="min-height:44px;padding:0 8px" data-a="health-hide" data-k="' + e(k) + '">Keep mine</button></div></div>';
  };

  PH.energySteps = function (k, d) {
    var s = load();
    return energySteps(d, s.steps[k], s.enabled, s.hidden[k], typeof root.stepsLogged === 'function' ? root.stepsLogged : null, s.preferHc);
  };

  // First-run: offer Health on the You tab's "One last thing" card (only until it is connected).
  PH.healthAsk = function () { return !load().enabled; };
  PH.extrasHealth = function () {
    if (load().enabled) return '';
    return '<div class="stack" style="gap:6px"><p class="small"><strong>Steps from Health Connect.</strong> Read only, on this phone. Your own numbers are never changed.</p><button class="btn" data-a="you" data-v="health">Set up Health</button></div>';
  };

  PH.row = function () { var s = load(); return ['health', 'Health', s.enabled ? (s.status === 'ok' ? 'Steps from Health Connect' : 'Connected, needs attention') : 'Steps from Health Connect, off']; };
  PH.view = function () { return viewHtml(); };

  PH.bindApp = function (c) {
    ctx = c; var on = c.on;
    on('health-connect', function () { connect().then(function () { c.render(); }); });
    on('health-sync', function () { sync(true).then(function () { c.render(); }); c.render(); });
    on('health-disconnect', function () { var s = load(); s.enabled = false; s.status = 'off'; save(s); c.render(); c.toast('Disconnected. Your own steps are untouched.'); });
    on('health-clear', function () {
      c.confirmSheet('Clear imported steps?', 'This removes only the copy Prakash keeps of Health Connect numbers. Steps you entered are not touched, and Health Connect itself is not changed.', 'Clear', function () { var s = load(); s.steps = {}; s.hidden = {}; save(s); c.render(); });
    });
    on('health-privacy', function () { var h = H(); if (h) h.showPrivacyPolicy().catch(function () {}); });
    on('health-prefer', function () { var s = load(); s.preferHc = !s.preferHc; save(s); c.render(); c.toast(s.preferHc ? 'Health Connect first is on.' : 'Health Connect first is off.'); });
    on('health-hide', function (b) { var s = load(); s.hidden[b.dataset.k] = true; save(s); c.closeSheet(); c.render(); c.toast('Showing your own number for that day.'); });
    on('health-adopt', function (b) {
      var k = b.dataset.k, n = Math.round(+b.dataset.n);
      if (!(n > 0)) return;
      c.setSteps(k, n); c.save(); c.closeSheet(); c.render(); c.toast(c.big(n) + ' steps saved as yours.');
    });
    // sync on app open and when the app returns to the foreground (throttled), only after opt-in
    setTimeout(function () { sync(false); }, 1500);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(false); });
  };
})(typeof window !== 'undefined' ? window : globalThis);
