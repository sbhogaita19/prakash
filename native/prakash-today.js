/* Prakash native: Today screen helpers (loaded only in the Capacitor build).
   PT.energyFold(k): the existing Energy card, folded to a one-line summary that opens on tap. Nothing is removed:
   the same card shows when opened, and it stays open across redraws until you close it. */
(function (root) {
  'use strict';
  var open = false;
  document.addEventListener('toggle', function (e) {
    var t = e.target; if (t && t.classList && t.classList.contains('today-energy')) open = !!t.open;
  }, true);
  root.PT = {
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
