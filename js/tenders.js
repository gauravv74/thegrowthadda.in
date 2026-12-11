/* GeM Tenders — shared helpers for tenders.html, tender.html, tender-account.html. Needs js/portal.js (TGA). */
(function () {
  'use strict';
  var E = function (s) { return TGA.esc(s); };

  function inr(n) {
    if (n == null || n === '' || isNaN(n)) return '—';
    n = Number(n);
    if (n === 0) return '₹0';
    if (n >= 1e7) return '₹' + (n / 1e7).toFixed(2).replace(/\.?0+$/, '') + ' Cr';
    if (n >= 1e5) return '₹' + (n / 1e5).toFixed(1).replace(/\.0$/, '') + ' L';
    return '₹' + Math.round(n).toLocaleString('en-IN');
  }

  // "2d 5h left" style label + urgency class.
  function closes(end) {
    var ms = new Date(end) - Date.now();
    if (!end || isNaN(ms)) return { label: '—', cls: '', ms: 0 };
    if (ms <= 0) return { label: 'Closed', cls: 'red', ms: ms };
    var h = Math.floor(ms / 36e5), d = Math.floor(h / 24);
    var label = d >= 1 ? d + 'd ' + (h % 24) + 'h' : h >= 1 ? h + 'h ' + Math.floor((ms % 36e5) / 6e4) + 'm' : Math.max(1, Math.floor(ms / 6e4)) + ' min';
    return { label: label, cls: ms < 2 * 864e5 ? 'red' : ms < 5 * 864e5 ? 'amber' : '', ms: ms };
  }

  function date(d, withTime) {
    if (!d) return '—';
    var o = { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' };
    if (withTime) { o.hour = 'numeric'; o.minute = '2-digit'; }
    return new Date(d).toLocaleString('en-IN', o);
  }

  var CATS = {};
  function setCats(list) { (list || []).forEach(function (c) { CATS[c.id] = c; }); }

  // "Pune, Nashik, Maharashtra +1" from the bid's saved places.
  function placeOf(t) {
    var cs = (t.cities && t.cities.length) ? t.cities : t.city ? [t.city] : [], ss = (t.states && t.states.length) ? t.states : t.state ? [t.state] : [];
    var parts = cs.slice(0, 2).concat(ss.slice(0, 2));
    return parts.join(', ') + (cs.length + ss.length > parts.length ? ' +' + (cs.length + ss.length - parts.length) : '');
  }

  function titleOf(t) { return t.title || t.bid_number; }

  function card(t) {
    var c = closes(t.end_at);
    var cls = 't-card' + (c.cls === 'red' ? ' urgent' : c.cls === 'amber' ? ' soon' : t.is_high_value ? ' hv' : '');
    var badges = [], cat = CATS[t.category];
    if (cat && cat.id !== 'other') badges.push('<span class="t-badge cat">' + cat.emoji + ' ' + E(cat.label) + '</span>');
    var where = placeOf(t);
    if (t.is_high_value) badges.push('<span class="t-badge gold">★ High value</span>');
    if (c.cls === 'red' && c.ms > 0) badges.push('<span class="t-badge red">Closing soon</span>');
    return '<article class="' + cls + '">' +
      '<div class="t-top">' + badges.join('') + '<span class="t-num" style="margin-left:auto">' + E(t.bid_number) + '</span></div>' +
      '<h3><a href="/tender.html?id=' + t.bid_id + '">' + E(titleOf(t)) + '</a></h3>' +
      '<div class="t-buyer">' + E([t.department, t.ministry].filter(Boolean).filter(function (v, i, s) { return s.indexOf(v) === i; }).join(' · ') || 'GeM buyer') + '</div>' +
      '<div class="t-loc">📍 ' + (where ? '<b>' + E(where) + '</b>' : '<span>Location: bid PDF mein</span>') + '</div>' +
      '<div class="t-meta">' +
        '<div><small>Qty</small><b>' + (t.quantity ? Number(t.quantity).toLocaleString('en-IN') : '—') + '</b></div>' +
        '<div><small>Published</small><b>' + (t.start_at ? date(t.start_at) : '—') + '</b></div>' +
        '<div><small>Closes in</small><b class="' + c.cls + '">' + c.label + '</b></div>' +
      '</div></article>';
  }

  function skeleton(n) {
    var one = '<article class="t-card"><div class="sk" style="height:14px;width:40%"></div><div class="sk" style="height:20px;width:90%"></div><div class="sk" style="height:14px;width:60%"></div><div class="sk" style="height:40px"></div><div class="sk" style="height:30px"></div></article>';
    return new Array(n + 1).join(one);
  }

  // Buy a plan: login (email code) → Razorpay → verify → account page.
  function buyPlan(planId, btn) {
    return TGA.session().then(function (s) {
      if (!s) { location.href = '/login.html?next=' + encodeURIComponent('/tender-account.html?buy=' + planId); return; }
      if (btn) btn.disabled = true;
      return Promise.all([
        TGA.api('/api/tenders', { body: { action: 'checkout', plan: planId } }),
        new Promise(function (res, rej) {
          if (window.Razorpay) return res();
          var sc = document.createElement('script'); sc.src = 'https://checkout.razorpay.com/v1/checkout.js'; sc.onload = res;
          sc.onerror = function () { rej(new Error('Razorpay load nahi hua. Internet check kariye.')); }; document.head.appendChild(sc);
        }),
      ]).then(function (r) {
        var o = r[0];
        return new Promise(function (resolve, reject) {
          var rzp = new window.Razorpay({
            key: o.key_id, order_id: o.order_id, amount: o.amount, currency: o.currency,
            name: 'The Growth Adda', description: o.title, prefill: { email: o.email }, readonly: { email: true }, theme: { color: '#f2b63c' },
            handler: function (resp) { TGA.api('/api/verify-payment', { body: resp }).then(resolve, reject); },
            modal: { ondismiss: function () { reject(Object.assign(new Error('cancelled'), { cancelled: true })); } },
          });
          rzp.on('payment.failed', function (e) { reject(new Error((e.error && e.error.description) || 'Payment fail ho gaya')); });
          rzp.open();
        });
      }).then(function () {
        location.href = '/tender-account.html?welcome=1';
      }, function (e) {
        if (btn) btn.disabled = false;
        if (!e.cancelled) TGA.toast(e.message, true);
      });
    });
  }

  function navInto(el) {
    if (!el) return;
    TGA.session().then(function (s) {
      el.innerHTML = s
        ? '<a class="btn btn-sm btn-ghost" href="/tender-account.html">My account</a>'
        : '<a class="btn btn-sm btn-ghost" href="/login.html?next=' + encodeURIComponent(location.pathname + location.search) + '">Login</a><a class="btn btn-sm" href="/tenders.html#pricing">Get Pro</a>';
    }).catch(function () {});
  }

  window.TT = { inr: inr, closes: closes, date: date, card: card, skeleton: skeleton, buyPlan: buyPlan, titleOf: titleOf, navInto: navInto, setCats: setCats, CATS: CATS, placeOf: placeOf };
})();
