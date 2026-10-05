/* Prakash native adapter. Loaded ONLY in the Capacitor build (copied into www/ by scripts/build-www.mjs);
   the web app never sees it. It calls native plugins by name through Capacitor.Plugins, so no
   bundler or npm import is needed in the browser page. (Capacitor 8's injected global exposes native
   plugins as Capacitor.Plugins.<Name>; they are read at call time because they appear after start-up.)

   1. navigator.share / navigator.canShare for files: Android WebView has neither. The app's existing
      "Save or send…" backup flow (offerBackup) then works unchanged and reaches Drive, Files, etc.
   2. window.__nativeSaveFile(name, blob): used by the app's download() on native, because a blob: anchor
      download silently does nothing in a WebView. It opens the same share sheet.
   3. Android Back button (@capacitor/app): close the open sheet or leaveable full-screen mode first; do nothing
      during a workout/meditation (a non-leaveable focus mode), so a session cannot be lost by accident;
      then step to Today; on Today, minimise the app (it keeps running, unlike exit).
   4. Quiet reminders (@capacitor/local-notifications): the app's "Stop" uses Notification.permission /
      requestPermission and navigator.serviceWorker.ready.then(reg => reg.showNotification(...)). There is no
      service worker natively, so these are emulated: permission via the OS prompt, showNotification as an
      immediate silent notification on a low-importance channel, and a tap calls the app's stopFromNotice().
      Nothing is scheduled: signals still only fire while the app process is running, as on the web.
   5. Talk recovery: the app's talk player is a plain <audio> element. A browser quietly retries a dropped
      connection; an Android WebView often just stops. A watchdog notices a talk that should be playing but has
      not advanced for ~12 s, reloads it at the same position and resumes (a few tries, with a pause between).
      It never acts on a talk you paused, and never plays anything that was not already playing. An error
      (which pauses the element and resets it to 0) is treated as an interruption, not as you pausing.
   6. Talks with the screen off: a foreground media-playback service (TalkService, native Java) runs while a talk
      plays, so Android does not treat the app as background and mute it.
   Temp files go in the app cache, are deleted straight after the share sheet closes, and any left over
   from a crash are removed at start-up. Nothing is written to shared storage by the app itself. */
(function () {
  var C = window.Capacitor;
  if (!(C && C.isNativePlatform && C.isNativePlatform())) return;
  function FS() { return C.Plugins.Filesystem; }
  function SH() { return C.Plugins.Share; }
  var DIR = 'CACHE', FOLDER = 'prakash-share';

  function toBase64(blob) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { var s = String(r.result), i = s.indexOf(','); res(i >= 0 ? s.slice(i + 1) : ''); };
      r.onerror = function () { rej(r.error || new Error('read failed')); };
      r.readAsDataURL(blob);
    });
  }
  function abort() { var e = new Error('Share canceled'); e.name = 'AbortError'; return e; }
  function clean() { try { return FS().rmdir({ path: FOLDER, directory: DIR, recursive: true }).catch(function () {}); } catch (e) { return Promise.resolve(); } }

  async function shareFile(file, title) {
    var safe = String(file.name).replace(/[^\w.\- ()]/g, '_');
    var path = FOLDER + '/' + safe;
    await clean();
    await FS().writeFile({ path: path, directory: DIR, data: await toBase64(file), recursive: true });
    try {
      var u = await FS().getUri({ path: path, directory: DIR });
      await SH().share({ title: title || safe, files: [u.uri], dialogTitle: 'Save or send' });
    } catch (e) {
      if (e && /cancel/i.test(String(e.message || e))) throw abort();
      throw e;
    } finally { clean(); }
  }

  navigator.canShare = function (d) { return !!(d && d.files && d.files.length); };
  navigator.share = async function (d) {
    if (!d || !d.files || !d.files.length) throw new TypeError('Only file sharing is supported here');
    return shareFile(d.files[0], d.title);
  };
  window.__nativeSaveFile = function (name, blob) { return shareFile(new File([blob], name, { type: blob.type || 'application/octet-stream' }), name); };
  // ---- 4. quiet notifications ----
  var LN = function () { return C.Plugins.LocalNotifications; }, NPERM = 'default', CH = 'prakash-stop';
  function mapPerm(d) { return d === 'granted' ? 'granted' : d === 'denied' ? 'denied' : 'default'; }
  function refreshPerm() { try { return LN().checkPermissions().then(function (r) { NPERM = mapPerm(r.display); }).catch(function () {}); } catch (e) { return Promise.resolve(); } }
  function Notif() { throw new TypeError('Use the service worker registration'); }
  Object.defineProperty(Notif, 'permission', { get: function () { return NPERM; } });
  Notif.requestPermission = function () {
    return LN().requestPermissions().then(function (r) { NPERM = mapPerm(r.display); return NPERM; }).catch(function () { return NPERM; });
  };
  try { Object.defineProperty(window, 'Notification', { value: Notif, configurable: true, writable: true }); } catch (e) {}
  var nid = 1;
  var reg = {
    showNotification: function (title, opts) {
      opts = opts || {};
      return LN().createChannel({ id: CH, name: 'The Stop (quiet)', description: 'Silent reminders to pause', importance: 2, vibration: false }).catch(function () {})
        .then(function () { return LN().schedule({ notifications: [{ id: nid = (nid % 2000000000) + 1, title: String(title), body: String(opts.body || ''), channelId: CH, smallIcon: 'ic_stat_prakash', isExactNotification: false, extra: opts.data || {} }] }); });
    }
  };
  var swStub = { ready: Promise.resolve(reg), controller: null, addEventListener: function () {}, removeEventListener: function () {}, register: function () { return Promise.reject(new Error('no service worker in the native app')); }, getRegistration: function () { return Promise.resolve(reg); } };
  try { Object.defineProperty(navigator, 'serviceWorker', { value: swStub, configurable: true }); } catch (e) {}

  // ---- 5. talk recovery ----
  // `want` = the listener intends the talk to be playing. It is set when playback starts and cleared only by a
  // pause that was NOT caused by an error (your own pause, Stop, another app taking audio focus). An error
  // pauses the element and resets its position, so it must not count as "you paused".
  // Foreground service: Android mutes or stops audio from an app it considers in the background (screen locked,
  // another app in front). While a talk is playing, a quiet "A talk is playing" notification keeps it going.
  var svcOn = false;
  function svc(on) {
    if (on === svcOn) return; svcOn = on;
    try { var T = C.Plugins.TalkService; if (T) (on ? T.start() : T.stop()).catch(function () { svcOn = !on; }); } catch (e) { svcOn = !on; }
  }
  var wd = { want: false, pos: 0, url: '', still: 0, tries: 0, next: 0, fixing: false, wired: null };
  function wire(a) {
    if (wd.wired === a) return; wd.wired = a;
    a.addEventListener('playing', function () { wd.want = true; wd.tries = 0; wd.still = 0; wd.fixing = false; svc(true); });
    a.addEventListener('timeupdate', function () { if (!a.seeking && !a.error && a.currentTime > 0) wd.pos = a.currentTime; });
    a.addEventListener('seeking', function () { if (a.currentTime > 0) wd.pos = a.currentTime; });   // where you asked to be
    a.addEventListener('pause', function () { if (!a.error && !a.ended && !wd.fixing) { wd.want = false; svc(false); } });
    a.addEventListener('ended', function () { wd.want = false; svc(false); });
  }
  function recover(a) {
    wd.fixing = true; wd.still = 0; wd.tries++;
    var src = a.src, at = wd.pos;
    var done = function () { wd.fixing = false; };
    a.addEventListener('loadedmetadata', function () {
      try { if (at > 0) a.currentTime = at; } catch (e) {}
      var p = a.play(); if (p && p.then) p.then(done, done); else done();
    }, { once: true });
    a.src = src; a.load();
    setTimeout(done, 20000);                                  // never stay "fixing" forever
  }
  function talkWatchdog() {
    try {
      var a = (typeof talkAudio !== 'undefined') ? talkAudio : null;
      if (!a) return; wire(a);
      if (!document.getElementById('talk-layer')) { wd.want = false; svc(false); return; }   // player closed (Stop): never restart
      if (a.src !== wd.url) { wd.url = a.src; wd.tries = 0; wd.still = 0; wd.next = 0; if (!a.src) { wd.want = false; svc(false); return; } }
      if (!wd.want || wd.fixing || !a.src || a.ended) return;
      var broken = !!a.error;                                  // an error pauses the element and resets it
      var stuck = !a.paused && a.readyState < 3;               // playing but out of data
      wd.still = stuck ? wd.still + 1 : 0;
      if (!broken && wd.still < 3) return;                     // 3 checks x 4 s: stuck for about 12 s
      if (wd.tries >= 40 || Date.now() < wd.next) return;      // keeps trying for several minutes, then gives up
      wd.next = Date.now() + Math.min(30000, 4000 + wd.tries * 3000);   // 4 s, 7 s, 10 s ... up to 30 s apart
      recover(a);
    } catch (e) { wd.fixing = false; }
  }
  setInterval(talkWatchdog, 4000);

  function onBack() {
    var d = document;
    if (d.querySelector('.sheet-back')) { d.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return; }
    var focus = d.querySelector('.focus-mode');
    if (focus) { if (focus.classList.contains('leaveable')) d.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return; }
    try { var t = typeof talkLayer === 'function' && talkLayer(); if (t && !t.classList.contains('mini')) { d.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return; } } catch (e) {}
    try { if (typeof tab !== 'undefined' && tab !== 'today' && typeof go === 'function') { go('today'); return; } } catch (e) {}
    var A = C.Plugins.App; if (A) (A.minimizeApp ? A.minimizeApp() : A.exitApp()).catch(function () {});
  }
  function d_resume() { document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshPerm(); }); }
  window.addEventListener('load', function () {
    clean();   // remove anything a crash left behind
    try { C.Plugins.App.addListener('backButton', onBack); } catch (e) {}
    refreshPerm();
    try { LN().addListener('localNotificationActionPerformed', function (ev) { var x = ev && ev.notification && ev.notification.extra; if (x && x.stop && typeof stopFromNotice === 'function') stopFromNotice(); }); } catch (e) {}
    d_resume();
  });   // remove anything a crash left behind
})();
