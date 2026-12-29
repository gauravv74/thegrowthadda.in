/* Home page: live tender board, course chooser, 4-step tryouts, curriculum picker. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var all = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  // ── Tabs: click, or arrow keys when a tab is focused ──
  all('[role=tablist]').forEach(function (list) {
    var tabs = all('[role=tab]', list);
    function pick(tab, focus) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1;
        $(t.getAttribute('aria-controls')).hidden = !on;
      });
      if (focus) tab.focus();
      list.dispatchEvent(new CustomEvent('pick', { detail: tabs.indexOf(tab) }));
    }
    list.addEventListener('click', function (e) { var t = e.target.closest('[role=tab]'); if (t) { pick(t); list.dispatchEvent(new CustomEvent('went', { detail: tabs.indexOf(t) })); } });
    list.addEventListener('go', function (e) { pick(tabs[e.detail]); });
    list.addEventListener('keydown', function (e) {
      var i = tabs.indexOf(document.activeElement), d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (i < 0 || !d) return;
      e.preventDefault(); i = (i + d + tabs.length) % tabs.length; pick(tabs[i], true); list.dispatchEvent(new CustomEvent('went', { detail: i }));
    });
    pick(tabs[0]);
  });

  // ── The climb: scroll position (or a click) decides the step; the gold trail follows ──
  (function () {
    var sec = $('how'), list = sec.querySelector('[role=tablist]'), camps = all('.camp', list), on = $('trailOn'), len = on.getTotalLength(), at = [.03, .4, .7, 1], cur = -1;
    on.style.strokeDasharray = len;
    camps.forEach(function (c, i) {
      var p = on.getPointAtLength(len * at[i]); c.style.left = p.x / 6 + '%'; c.style.top = p.y / 4.3 + '%';
      if (i === 2) c.classList.add('l');
    });
    list.addEventListener('pick', function (e) {
      cur = e.detail; on.style.strokeDashoffset = len * (1 - at[cur]);
      camps.forEach(function (c, i) { c.classList.toggle('done', i <= cur); });
    });
    var room = function () { return sec.offsetHeight - innerHeight; }, pinned = function () { return room() > innerHeight; };
    var top = function () { return sec.getBoundingClientRect().top + scrollY - 64; };
    addEventListener('scroll', function () {
      if (!pinned()) return;
      var i = Math.max(0, Math.min(3, Math.floor((scrollY - top()) / room() * 4)));
      if (i !== cur) list.dispatchEvent(new CustomEvent('go', { detail: i }));
    }, { passive: true });
    list.addEventListener('went', function (e) { if (pinned()) scrollTo({ top: top() + room() * (e.detail + .5) / 4, behavior: 'instant' }); });
    list.dispatchEvent(new CustomEvent('go', { detail: 0 }));
  })();

  // ── Live tender board ──
  var board = $('board'), CACHE = {}, CUR = '';
  function left(end) {
    var h = Math.floor((new Date(end) - Date.now()) / 36e5);
    return { t: h >= 24 ? Math.floor(h / 24) + ' din' : Math.max(1, h) + ' ghante', soon: h < 48 };
  }
  function rowOf(t) {
    var l = left(t.end_at), name = String(t.title || '').split(/,(?!\s)/)[0].replace(/\s+/g, ' ').trim() || t.bid_number;
    var by = t.department || t.ministry || 'GeM buyer';
    return '<a class="bd-r lit" href="/tender.html?id=' + encodeURIComponent(t.bid_id) + '"><small>' + (t.quantity ? 'Quantity' : 'Service') + '</small><big>' + (t.quantity ? Number(t.quantity).toLocaleString('en-IN') : 'GeM bid') + '</big><strong>' + esc(name) + '</strong><small>' + esc(by) + '</small><em' + (l.soon ? ' class="soon"' : '') + '>' + l.t + ' baaki</em></a>';
  }
  function get(cat) {
    if (!CACHE[cat]) CACHE[cat] = fetch('/api/tenders?sort=new' + (cat ? '&cat=' + encodeURIComponent(cat) : '')).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    return CACHE[cat];
  }
  function show(cat) {
    CUR = cat;
    all('button', $('bdCats')).forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-cat') === cat); });
    $('bdAll').href = '/tenders.html' + (cat ? '?cat=' + encodeURIComponent(cat) : '');
    get(cat).then(function (d) {
      if (CUR !== cat) return;
      var open = (d.items || []).filter(function (t) { return !t.locked && new Date(t.end_at) > Date.now(); }).slice(0, 3);
      $('bdList').innerHTML = open.map(rowOf).join('') || '<p class="bd-r">Is category mein abhi koi khula tender nahi hai.</p>';
      $('bdAll').textContent = cat ? 'Is category ke saare tenders' : 'Saare tenders dekhiye';
    }).catch(function () {
      delete CACHE[cat];
      if (CUR === cat) $('bdList').innerHTML = '<p class="bd-r">Tenders abhi load nahi hue. Tenders page par dekhiye.</p>';
    });
  }
  if (board) {
    $('bdCats').addEventListener('click', function (e) { var b = e.target.closest('[data-cat]'); if (b) show(b.getAttribute('data-cat')); });
    show('');
    fetch('/api/tenders?stats=1').then(function (r) { return r.json(); }).then(function (s) {
      if (s.open) $('bdCount').textContent = Number(s.open).toLocaleString('en-IN') + ' tenders khule hain';
      var top = (s.categories || []).filter(function (c) { return c.n && c.id !== 'other'; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 5);
      $('bdCats').insertAdjacentHTML('beforeend', top.map(function (c) { return '<button type="button" data-cat="' + esc(c.id) + '" aria-pressed="false">' + esc(c.label) + '</button>'; }).join(''));
    }).catch(function () {});
  }

  // ── Hero: the open tenders one after another ──
  (function () {
    var t = $('heroT'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    get('').then(function (d) {
      var open = (d.items || []).filter(function (x) { return !x.locked && new Date(x.end_at) > Date.now(); }), i = 0;
      if (!open.length) return;
      var put = function () {
        var x = open[i++ % open.length], name = String(x.title || '').split(/,(?!\s)/)[0].replace(/\s+/g, ' ').trim();
        t.href = '/tender.html?id=' + encodeURIComponent(x.bid_id);
        t.querySelector('b').textContent = (x.quantity ? Number(x.quantity).toLocaleString('en-IN') + ' × ' : '') + name;
        t.querySelector('em').textContent = left(x.end_at).t + ' baaki';
        t.classList.remove('sw'); void t.offsetWidth; t.classList.add('sw');
      };
      put(); if (!calm && open.length > 1) setInterval(function () { if (!document.hidden && !t.matches(':hover, :focus')) put(); }, 4000);
    }).catch(function () {});
  })();

  // ── Step 1: documents checklist ──
  var docs = all('#docs input');
  function ready() {
    var n = docs.filter(function (d) { return d.checked; }).length;
    $('docBar').style.width = n / docs.length * 100 + '%';
    $('docOut').textContent = n === docs.length ? 'Sab taiyar hai. Ab registration shuru kar sakte hain.' : n ? n + ' taiyar, ' + (docs.length - n) + ' baaki.' : 'Jo aapke paas hai us par tick kijiye.';
  }
  docs.forEach(function (d) { d.addEventListener('change', ready); }); if (docs.length) ready();

  // ── Step 2: pick the right category ──
  $('catQ').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    all('button', this).forEach(function (x) { x.className = ''; });
    var ok = b.hasAttribute('data-ok'); b.className = ok ? 'ok' : 'no';
    $('catOut').textContent = (ok ? 'Sahi. ' : 'Yeh sahi nahi hai. ') + b.getAttribute('data-why');
  });

  // ── Step 4: rate calculator ──
  function rate() {
    var c = +$('rCost').value, m = +$('rMargin').value, r = function (n) { return '₹' + Math.round(n).toLocaleString('en-IN'); };
    $('rCostV').textContent = r(c); $('rMarginV').textContent = m + '%';
    $('rOut').textContent = r(c * (1 + m / 100) * 1.18);
    $('rProfit').textContent = 'Ek piece par munafa ' + r(c * m / 100);
  }
  ['rCost', 'rMargin'].forEach(function (id) { $(id).addEventListener('input', rate); }); rate();

  // ── Curriculum in two columns, so opening one module does not stretch its neighbour ──
  (function () {
    var box = $('mods'), m = all('.mod', box);
    [m.slice(0, 5), m.slice(5)].forEach(function (g) { var c = document.createElement('div'); c.className = 'mod-col'; g.forEach(function (x) { c.appendChild(x); }); box.appendChild(c); });
  })();

  // ── Curriculum picker: marks the modules to look at first ──
  var WHO = {
    shop: [[3, 4, 5], 'Dukaandaar ke liye: reseller ka role, sahi listing aur apne maal ke tenders.'],
    maker: [[3, 4, 8], 'Manufacturer ke liye: OEM ka role, catalogue aur sahi rate.'],
    job: [[1, 2, 5], 'Job ke saath: GeM ki samajh, registration aur tender khojna.'],
    fresh: [[1, 2, 3], 'Naye logon ke liye: pehle GeM, registration aur apna role samajhiye.']
  };
  $('whoPick').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var off = b.getAttribute('aria-pressed') === 'true', w = WHO[b.getAttribute('data-who')];
    all('button', this).forEach(function (x) { x.setAttribute('aria-pressed', !off && x === b); });
    all('#mods .mod').forEach(function (m, i) { m.classList.toggle('pick', !off && w[0].indexOf(i + 1) >= 0); });
    $('whoOut').textContent = off ? '' : w[1];
  });

  // ── Instagram numbers: refreshed daily by /api/insta, written the way Instagram writes them ──
  function short(n) {
    var k = n >= 1e6 ? [1e6, 'M'] : n >= 1e4 ? [1e3, 'K'] : null;
    return k ? String(Math.floor(n / k[0] * 10 + 1e-6) / 10) + k[1] : n.toLocaleString('en-IN');
  }
  fetch('/api/insta').then(function (r) { return r.ok ? r.json() : {}; }).then(function (d) {
    all('[data-ig]').forEach(function (el) { var n = d[el.getAttribute('data-ig')]; if (n > 0) el.textContent = short(n); });
  }).catch(function () {});
})();
