/* Prakash native: Today screen helpers (loaded only in the Capacitor build).
   PT.energyFold(k): the existing Energy card, folded to a one-line summary that opens on tap. Nothing is removed:
   the same card shows when opened, and it stays open across redraws until you close it. */
(function (root) {
  'use strict';
  var open = false;
  document.addEventListener('toggle', function (e) {
    var t = e.target; if (t && t.classList && t.classList.contains('today-energy')) open = !!t.open;
  }, true);
  var UI_KEY = 'prakash-ui-v1';
  function ui() { try { return JSON.parse(localStorage.getItem(UI_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function uiSave(o) { try { localStorage.setItem(UI_KEY, JSON.stringify(o)); } catch (e) {} }
  var GROUPS = [
    ['About you', ['goals', 'body', 'mirror']],
    ['Your data', ['backup', 'health']],
    ['Prakash', ['settings', 'about']]
  ];
  var CAPTIONS = {
    sit: 'Timed meditations, or sit with no goal.',
    listen: 'Osho\u2019s talks, by theme or by series.',
    write: 'Your journal. It stays on this phone and is never sent anywhere.'
  };
  root.PT = {
    /* The Stop, explained once: a one-line hint on the card for your first three Stops, then it goes. */
    stopHint: function () {
      var n = +ui().stopSeen || 0; if (n >= 3) return '';
      return '<span class="tiny" style="display:block">A pause signal: stop for a moment, just as you are. Tap \u201cleave\u201d when you are ready.</span>';
    },
    stopSeen: function () { var o = ui(); o.stopSeen = (+o.stopSeen || 0) + 1; uiSave(o); },
    /* You tab: the same rows, in four clear groups (Quiet and Larger text stay at the top). */
    groupRows: function (rows, esc) {
      var by = {}; rows.forEach(function (r) { by[r[0]] = r; });
      var used = {}, out = '';
      var row = function (r) { return '<button class="navrow" data-a="you" data-v="' + r[0] + '"><span>' + esc(r[1]) + '<small>' + esc(r[2]) + '</small></span></button>'; };
      GROUPS.forEach(function (g, i) {
        var items = g[1].map(function (k) { used[k] = 1; return by[k]; }).filter(Boolean);
        if (i === GROUPS.length - 1) rows.forEach(function (r) { if (!used[r[0]]) { items.push(r); used[r[0]] = 1; } });   // anything new lands in the last group
        if (!items.length) return;
        out += '<span class="eyebrow" style="display:block;margin:' + (out ? '22px' : '8px') + ' 4px 2px">' + esc(g[0]) + '</span>' + items.map(row).join('');
      });
      return '<div>' + out + '</div>';
    },
    /* Practice: one plain line saying what each section is for. */
    practiceCaption: function (v) { return CAPTIONS[v] ? '<p class="tiny" style="margin:2px 2px 0">' + CAPTIONS[v] + '</p>' : ''; },
    energyFold: function (k) {
      try {
        if (typeof energyHtml !== 'function' || typeof energyDay !== 'function') return typeof energyHtml === 'function' ? energyHtml(k) : '';
        var inner = energyHtml(k); if (!inner) return '';
        var e = energyDay(k), bits = [];
        if (e.logged) bits.push(big(e.in) + ' kcal in');
        if (e.full && e.out != null) bits.push('~' + big(e.out) + ' out');
        var sum = bits.join(' · ') || 'Food and movement';
        // the folded card supplies its own chrome and title, so drop the inner card's
        inner = inner.replace('class="card stack"', 'class="stack"').replace(/<h2[^>]*>Energy in and out<\/h2>/, '');
        return '<details class="card fold today-energy"' + (open ? ' open' : '') + '><summary><span>Energy in and out<span class="tiny" style="display:block;font-weight:400;margin-top:2px">' + sum + '</span></span></summary><div style="padding-top:6px">' + inner + '</div></details>';
      } catch (err) { return typeof energyHtml === 'function' ? energyHtml(k) : ''; }
    }
  };
})(window);
