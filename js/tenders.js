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

  // Category look: [tile colour, icon colour, icon].
  var LOOK = {
    furniture: ['#fdebd9', '#a84a0b', '<path d="M6 11V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v6M4 11h16v5H4zM6 16v5M18 16v5"/>'],
    it: ['#dfeaff', '#1d4fbf', '<rect x="4" y="4" width="16" height="11" rx="2"/><path d="M2 20h20"/>'],
    cctv: ['#ece4ff', '#6334b5', '<path d="M3 6l14 4-2 6L2 12zM8 14v6H3M17 11l4 2-1 3-4-1"/>'],
    electrical: ['#fff0c4', '#7d5a00', '<path d="M9 18h6M10 21h4M8 14a6 6 0 1 1 8 0c-.7.7-1 1.300-1 2H9c0-.7-.3-1.300-1-2z"/>'],
    appliances: ['#d9f2f4', '#0b6872', '<path d="M12 2v20M3.500 7l17 10M20.500 7l-17 10"/>'],
    medical: ['#ffe3e7', '#b4233f', '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/>'],
    manpower: ['#dfeaff', '#1d4fbf', '<circle cx="9" cy="8" r="3.500"/><path d="M2 20c0-4 3-6 7-6s7 2 7 6M16 5a3.500 3.500 0 0 1 0 6.500M18 14.500c2.500.8 4 2.600 4 5.500"/>'],
    vehicles: ['#d9f2f4', '#0b6872', '<path d="M3 16v-4l3-6h11l4 6v4zM3 12h18"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>'],
    stationery: ['#ece4ff', '#6334b5', '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5"/>'],
    cleaning: ['#d9f2f4', '#0b6872', '<path d="M9 9h6l2 4v8H7v-8zM10 9V5h5l3 2M10 5H8"/>'],
    construction: ['#fdebd9', '#a84a0b', '<path d="M3 20h18M5 20V9l7-5 7 5v11M9 20v-6h6v6"/>'],
    textiles: ['#ffe3e7', '#b4233f', '<path d="M8 3l-6 4 2 5 3-1v10h10V11l3 1 2-5-6-4a4 4 0 0 1-8 0z"/>'],
    food: ['#e0f4e5', '#177040', '<path d="M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21v-8M17 13c-3 0-3-10 0-10 2 0 3 4 3 7 0 2-1 3-3 3z"/>'],
    education: ['#ece4ff', '#6334b5', '<path d="M9 3h6M10 3v6L4 19a1.500 1.500 0 0 0 1.300 2h13.400a1.500 1.500 0 0 0 1.300-2L14 9V3M7.500 15h9"/>'],
    safety: ['#ffe3e7', '#b4233f', '<path d="M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6zM8.500 12l2.500 2.500 4.500-5"/>'],
    agriculture: ['#e0f4e5', '#177040', '<path d="M12 21v-9M12 12C12 7 8 5 3 5c0 5 3 7 9 7zM12 15c0-4 3-6 9-6 0 5-3 7-9 6z"/>'],
    services: ['#fff0c4', '#7d5a00', '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V4h6v3M3 13h18"/>'],
    other: ['#e4e8f4', '#414a6b', '<path d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8"/>'],
  };
  function icon(id) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (LOOK[id] || LOOK.other)[2] + '</svg>'; }
  function tint(id) { var l = LOOK[id] || LOOK.other; return '--c:' + l[0] + ';--i:' + l[1]; }
  function buyerOf(t) { return [t.department, t.ministry].filter(Boolean).filter(function (v, i, s) { return s.indexOf(v) === i; }).join(' · ') || 'GeM buyer'; }

  function row(t, cls, attrs, title, more) {
    var c = closes(t.end_at), cat = CATS[t.category], where = placeOf(t);
    return '<article class="t-card' + cls + '" ' + attrs + '>' +
      '<span class="t-ico" style="' + tint(t.category) + '">' + icon(t.category) + '</span>' +
      '<div class="t-body">' + title + more +
        '<div class="t-loc">' + (where ? E(where) : 'Location bid PDF mein') + (cat && cat.id !== 'other' ? ' · ' + E(cat.label) : '') + (t.is_high_value ? ' · <b>High value</b>' : '') + '</div></div>' +
      '<div class="t-end"><b class="' + c.cls + '">' + c.label + '</b><small>' + (c.ms > 0 ? 'mein band' : '') + '</small></div></article>';
  }

  function card(t) {
    return row(t, '', 'data-id="' + t.bid_id + '"', '<h3><a href="/tender.html?id=' + t.bid_id + '">' + E(titleOf(t)) + '</a></h3>' + moreItems(t),
      '<div class="t-buyer">' + E(buyerOf(t)) + (t.quantity ? ' · Quantity ' + Number(t.quantity).toLocaleString('en-IN') : '') + '</div>');
  }

  // A tender a free visitor can't open: real category, place and closing time, everything else blurred.
  // The blurred lines are filler, not the real text, so nothing is hidden in the page.
  function lockedCard(t) {
    return row(t, ' t-lock', 'data-locked tabindex="0" role="button" aria-label="Locked tender. Pro mein dekho"',
      '<div class="t-blur"><i style="width:min(320px,80%)"></i><i style="width:min(210px,55%)"></i></div>', '<span class="t-pro">Pro mein khulega</span>');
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
      '<ul class="t-pick-why"><li>Saare tenders, poori list</li><li>Roz subah aapke tenders email pe</li><li>Payment ke baad 1 minute mein kaam aur area chuno</li></ul>' +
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
    var one = '<article class="t-card t-load"><div class="sk" style="height:14px;width:40%"></div><div class="sk" style="height:20px;width:90%"></div><div class="sk" style="height:14px;width:60%"></div></article>';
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
            name: 'The Growth Adda', description: o.title, prefill: { contact: TGA.PHONE, email: o.email }, readonly: { email: true }, theme: { color: '#f5b932' },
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

  // "Hum bhar denge" on an open tender. The tender id travels along, so the buyer need not send it again.
  function filing(t) {
    if (closes(t.end_at).ms <= 0) return '';
    var a = function (k, name, note, p) { return '<a href="/tender-filing-' + k + '.html?t=' + Number(t.bid_id) + '"><span><b>' + name + '</b>' + note + '</span><strong>₹' + p + '</strong></a>'; };
    return '<div class="tfc"><h2>We can file this tender for you</h2><p>Documents, technical details and bid submission.</p>' +
      a('product', 'Product tender', 'You supply goods', '1,499') + a('service', 'Service tender', 'You provide a service', '1,999') + '<small>Winning the tender is not guaranteed.</small></div>';
  }

  // Same offer as one button, next to the ₹9 button. GeM service bids say so in their title; the page it opens has both.
  function filingBtn(t) {
    if (closes(t.end_at).ms <= 0) return '';
    var s = /\b(services?|hiring|manpower|outsourc\w*|catering|rental|leas(e|ing)|housekeeping)\b/i.test(t.title || '');
    return '<a class="tfb" href="/tender-filing-' + (s ? 'service' : 'product') + '.html?t=' + Number(t.bid_id) + '"><span>Tender filing <b>₹' + (s ? '1,999' : '1,499') + '</b></span><small>We prepare the documents and file the bid</small></a>';
  }

  window.TT = { filing: filing, filingBtn: filingBtn, icon: icon, tint: tint, buyerOf: buyerOf, inr: inr, closes: closes, date: date, card: card, lockedCard: lockedCard, skeleton: skeleton, buyPlan: buyPlan, titleOf: titleOf, itemsOf: itemsOf, navInto: navInto, setCats: setCats, CATS: CATS, placeOf: placeOf, setPlans: setPlans, planCards: planCards, showPlans: showPlans, start: start, me: me };
})();
