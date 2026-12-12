/* GeM Tenders — shared helpers for tenders.html, tender.html, tender-account.html. Needs js/portal.js (TGA). */
(function () {
  'use strict';
  var E = function (s) { return TGA.esc(s); };

  // Meta pixel (omkat) for the tender funnel: PageView + ViewContent, Lead once per browser when logged in,
  // InitiateCheckout on plan pay, Purchase after verified payment.
  var PIXEL = '1121105617218977';
  (function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
    if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0;
    t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
  function px() { try { if (window.fbq) fbq.apply(null, arguments); } catch (e) {} }
  px('init', PIXEL); px('track', 'PageView');
  if (/\/tenders?(\.html)?$/.test(location.pathname)) px('track', 'ViewContent', { content_name: 'GeM Tenders', content_category: 'tenders' });
  function trackLead() { try { if (localStorage.getItem('tt_lead')) return; localStorage.setItem('tt_lead', '1'); } catch (e) {} px('track', 'Lead', { content_name: 'GeM Tenders signup' }); }
  setTimeout(function () { if (window.TGA && TGA.session) TGA.session().then(function (s) { if (s) trackLead(); }).catch(function () {}); }, 0);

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

  // GeM joins a bid's items with "," (no space) and often repeats them: "Chair,Chair,Table".
  // Names that have their own ", " (with a space) stay whole.
  function itemsOf(t) {
    var seen = {}, out = [];
    String(t.title || '').split(/,(?!\s)/).forEach(function (x) {
      x = x.replace(/\s+/g, ' ').trim(); var k = x.toLowerCase();
      if (x && !seen[k]) { seen[k] = 1; out.push(x); }
    });
    return out;
  }
  function titleOf(t) { return itemsOf(t)[0] || t.bid_number; }
  function moreItems(t) {
    var it = itemsOf(t);
    return it.length > 1 ? '<div class="t-items">+' + (it.length - 1) + ' aur item' + (it.length > 2 ? 's' : '') + ': ' + E(it.slice(1, 4).join(', ')) + (it.length > 4 ? '…' : '') + '</div>' : '';
  }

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
      '<h3><a href="/tender.html?id=' + t.bid_id + '">' + E(titleOf(t)) + '</a></h3>' + moreItems(t) +
      '<div class="t-buyer">' + E([t.department, t.ministry].filter(Boolean).filter(function (v, i, s) { return s.indexOf(v) === i; }).join(' · ') || 'GeM buyer') + '</div>' +
      '<div class="t-loc">📍 ' + (where ? '<b>' + E(where) + '</b>' : '<span>Location: bid PDF mein</span>') + '</div>' +
      '<div class="t-meta">' +
        '<div><small>Qty</small><b>' + (t.quantity ? Number(t.quantity).toLocaleString('en-IN') : '—') + '</b></div>' +
        '<div><small>Published</small><b>' + (t.start_at ? date(t.start_at) : '—') + '</b></div>' +
        '<div><small>Closes in</small><b class="' + c.cls + '">' + c.label + '</b></div>' +
      '</div></article>';
  }

  // A tender a free visitor can't open: real category, place and closing time, everything else blurred.
  // The blurred lines are filler, not the real text, so nothing is hidden in the page.
  function lockedCard(t) {
    var c = closes(t.end_at), cat = CATS[t.category], where = placeOf(t);
    return '<article class="t-card t-lock" data-locked tabindex="0" role="button" aria-label="Locked tender. Pro mein dekho">' +
      '<div class="t-top">' + (cat && cat.id !== 'other' ? '<span class="t-badge cat">' + cat.emoji + ' ' + E(cat.label) + '</span>' : '') +
        (t.is_high_value ? '<span class="t-badge gold">★ High value</span>' : '') + '<span class="t-num t-lock-ico" style="margin-left:auto">🔒 Pro</span></div>' +
      '<div class="t-blur"><i style="width:92%"></i><i style="width:64%"></i></div>' +
      '<div class="t-blur sm"><i style="width:55%"></i></div>' +
      '<div class="t-loc">📍 ' + (where ? '<b>' + E(where) + '</b>' : '<span>Location: bid PDF mein</span>') + '</div>' +
      '<div class="t-meta">' +
        '<div><small>Qty</small><b class="t-fog">000</b></div>' +
        '<div><small>Published</small><b class="t-fog">00 Dec</b></div>' +
        '<div><small>Closes in</small><b class="' + c.cls + '">' + c.label + '</b></div>' +
      '</div></article>';
  }

  // ─── Plans first: "Mere tenders set karo" → plan → login + payment → choose work & area ───
  var PLANS = [{ id: 'monthly', label: 'Monthly', rupees: 499 }, { id: 'yearly', label: 'Yearly', rupees: 3999 }];
  function setPlans(list) { if (list && list.length) PLANS = list; }

  function planCards(opts) {
    opts = opts || {};
    var m = (PLANS.filter(function (p) { return p.id === 'monthly'; })[0] || {}).rupees;
    return '<div class="t-pick">' + PLANS.slice().sort(function (a, b) { return a.id === 'yearly' ? -1 : b.id === 'yearly' ? 1 : 0; }).map(function (p) {
      var yr = p.id === 'yearly', save = yr && m && m * 12 > p.rupees ? Math.round(100 - p.rupees * 100 / (m * 12)) : 0;
      return '<div class="t-pick-c' + (yr ? ' best' : '') + '">' + (save ? '<span class="tag">Save ' + save + '%</span>' : '') +
        '<b>Pro ' + E(p.label) + '</b><div class="pr">₹' + p.rupees.toLocaleString('en-IN') + '<small>' + (yr ? ' /saal' : ' /mahina') + '</small></div>' +
        '<small class="muted">' + (yr ? '≈ ₹' + Math.round(p.rupees / 12).toLocaleString('en-IN') + ' mahina · ' + 366 + ' din' : '31 din · try karne ke liye') + '</small>' +
        '<button class="btn' + (yr ? '' : ' btn-ghost') + '" data-plan="' + p.id + '">' + (opts.extend ? 'Extend' : 'Choose') + ' ' + E(p.label) + ' →</button></div>';
    }).join('') + '</div>';
  }

  function showPlans(why) {
    var old = document.getElementById('tPlans'); if (old) old.remove();
    var el = document.createElement('div');
    el.id = 'tPlans'; el.className = 't-modal'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = '<div class="t-modal-box"><button class="t-x" aria-label="Close" data-close>×</button>' +
      '<div class="t-flow"><span class="on">1 · Plan</span><span>2 · Payment</span><span>3 · Kaam &amp; area</span></div>' +
      '<h2>' + E(why || 'Pehle plan chuno') + '</h2>' +
      '<p class="muted">Pro mein saare tenders khulte hain, aur roz subah 8 baje sirf aapke kaam aur area ke naye tenders email pe.</p>' +
      planCards() +
      '<ul class="t-pick-why"><li>✅ Saare tenders, poori list</li><li>✅ Roz subah aapke tenders email pe</li><li>✅ Payment ke baad 1 minute mein kaam aur area chuno</li></ul>' +
      '<p class="t-fine">Login sirf email pe code se. Koi auto-renew nahi: plan khatam, paise katna band.</p></div>';
    document.body.appendChild(el);
    document.body.style.overflow = 'hidden';
    var close = function () { el.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', esc); };
    var esc = function (e) { if (e.key === 'Escape') close(); };
    el.addEventListener('click', function (e) { if (e.target === el || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', esc);
    var b = el.querySelector('.best [data-plan]'); if (b) b.focus();
  }

  // Where "Mere tenders set karo" goes: Pro → set work & area; everyone else → plans first.
  var ME = null;
  function me() {
    if (ME) return ME;
    ME = TGA.session().then(function (s) { return s ? TGA.api('/api/tenders', { body: { action: 'me' } }) : null; }).catch(function () { return null; });
    return ME;
  }
  function start(why) {
    return me().then(function (m) {
      if (m && m.pro) { location.href = '/tender-account.html'; return; }
      if (m && m.plans) setPlans(m.plans);
      showPlans(why);
    });
  }

  document.addEventListener('click', function (e) {
    var s = e.target.closest('[data-start]');
    if (s) { e.preventDefault(); start(s.getAttribute('data-start') || ''); return; }
    var l = e.target.closest('[data-locked]');
    if (l) { e.preventDefault(); start('Ye tender Pro mein khulega'); return; }
    var b = e.target.closest('[data-plan]');
    if (b) { e.preventDefault(); buyPlan(b.getAttribute('data-plan'), b); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.closest && e.target.closest('[data-locked]')) start('Ye tender Pro mein khulega'); });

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
        px('track', 'InitiateCheckout', { content_name: 'GeM Tenders ' + planId, value: o.amount / 100, currency: 'INR', num_items: 1 });
        return new Promise(function (resolve, reject) {
          var rzp = new window.Razorpay({
            key: o.key_id, order_id: o.order_id, amount: o.amount, currency: o.currency,
            name: 'The Growth Adda', description: o.title, prefill: { email: o.email }, readonly: { email: true }, theme: { color: '#f2b63c' },
            handler: function (resp) { TGA.api('/api/verify-payment', { body: resp }).then(function (v) { px('track', 'Purchase', { content_name: 'GeM Tenders ' + planId, value: o.amount / 100, currency: 'INR' }); setTimeout(function () { resolve(v); }, 600); }, reject); },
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
        : '<a class="btn btn-sm btn-ghost" href="/login.html?next=' + encodeURIComponent(location.pathname + location.search) + '">Login</a><a class="btn btn-sm" href="/tenders.html#pricing" data-start>Get Pro</a>';
    }).catch(function () {});
  }

  window.TT = { inr: inr, closes: closes, date: date, card: card, lockedCard: lockedCard, skeleton: skeleton, buyPlan: buyPlan, titleOf: titleOf, itemsOf: itemsOf, navInto: navInto, setCats: setCats, CATS: CATS, placeOf: placeOf, setPlans: setPlans, planCards: planCards, showPlans: showPlans, start: start, me: me };
})();
