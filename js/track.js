/* First-party site analytics: page views, clicks, scroll depth and payment steps go to our own /api/beacon
 * (stored in Supabase, read in /admin.html → Analytics). Nothing goes to a third party, no IP is stored.
 * A random visitor id lives in localStorage, a visit id per tab. Other scripts can call window.tgaTrack(kind, target). */
(function () {
  'use strict';
  if (window.tgaTrack) return;
  function rid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }
  function keep(store, key) {
    try { var v = store.getItem(key); if (!v) { v = rid(); store.setItem(key, v); } return v; } catch (e) { return rid(); }
  }
  // Logged-in buyers: the email from the Supabase session in this browser, so a known student is told apart from a new visitor.
  function email() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (/^sb-.*-auth-token$/.test(k)) { var s = JSON.parse(localStorage.getItem(k) || 'null'); return (s && s.user && s.user.email) || ''; }
      }
    } catch (e) {}
    return '';
  }
  var vid = keep(localStorage, 'tga_vid'), sid = keep(sessionStorage, 'tga_sid');
  function track(kind, target, extra) {
    try {
      var b = { k: kind, t: String(target || '').slice(0, 80), p: location.pathname, v: vid, s: sid, e: email() || undefined };
      for (var x in extra || {}) b[x] = extra[x];
      var body = JSON.stringify(b);
      if (navigator.sendBeacon && navigator.sendBeacon('/api/beacon', new Blob([body], { type: 'text/plain' }))) return;
      fetch('/api/beacon', { method: 'POST', body: body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(function () {});
    } catch (e) { /* analytics never breaks the page */ }
  }
  window.tgaTrack = track;
  window.tgaVid = vid;  // sent with a payment order, so a sale can be matched to the visit it came from

  var q = new URLSearchParams(location.search);
  track('view', document.title, {
    r: document.referrer || '', u: q.get('utm_source') || q.get('ref') || q.get('src') || '',
    c: q.get('utm_campaign') || q.get('utm_content') || '', a: q.get('fbclid') ? 'fb' : q.get('gclid') ? 'g' : '',
  });

  function label(el) {
    var t = el.getAttribute('data-track') || el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || el.getAttribute('href') || '';
    return t.replace(/\s+/g, ' ').trim().slice(0, 60);
  }
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest && e.target.closest('[data-track], a, button, [role="button"], summary');
    if (!el) return;
    var name = label(el), href = el.getAttribute('href') || '';
    if (!name) return;
    var kind = /wa\.me|whatsapp/i.test(href) ? 'whatsapp'
      : el.hasAttribute('data-checkout') || /buy=|rzp\.io|razorpay/i.test(href) || /\b(buy|pay|enrol|enroll|join now|book|unlock|kharid)/i.test(name) ? 'buy'
      : /video|demo|watch/i.test(name) ? 'video' : 'click';
    track(kind, name);
  }, { capture: true, passive: true });

  // A course page's own preview video.
  document.addEventListener('play', function (e) {
    if (e.target && e.target.tagName === 'VIDEO' && !e.target._tgaPlayed) { e.target._tgaPlayed = 1; track('video', 'played ' + ((e.target.currentSrc || '').split('/').pop() || 'video').slice(0, 40)); }
  }, true);

  // How far down people read: 50% and 90% of the page, once each.
  var marks = { 50: 0, 90: 0 };
  window.addEventListener('scroll', function () {
    var h = document.documentElement.scrollHeight - innerHeight;
    if (h < 200) return;
    var pct = (scrollY / h) * 100;
    for (var m in marks) if (!marks[m] && pct >= m) { marks[m] = 1; track('scroll', m + '%'); }
  }, { passive: true });

  // Time on page: one ping when the visitor leaves or switches away.
  var left = false;
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && !left) { left = true; track('leave', ''); } });
})();
