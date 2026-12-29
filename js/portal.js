/* The Growth Adda — course portal client (login, buy, API calls).
 * Needs supabase-js UMD loaded first. Config comes from /api/config (Vercel env vars). */
(function () {
  'use strict';
  // Our own number, filled in so Razorpay skips its contact screen and opens on the QR / UPI options.
  // The server never saves it as the buyer's (OUR_PHONE in api/_lib.js, js/checkout.js): keep all three the same.
  var OUR_PHONE = '+918007974088';
  var state = { cfg: null, sb: null, readyP: null };

  function ready() {
    if (state.readyP) return state.readyP;
    state.readyP = fetch('/api/config').then(function (r) { return r.json(); }).then(function (cfg) {
      if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) throw new Error('Portal is not set up yet (Supabase keys missing).');
      state.cfg = cfg;
      state.sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      });
      return state;
    });
    return state.readyP;
  }

  function session() {
    return ready().then(function (s) { return s.sb.auth.getSession(); }).then(function (r) { return r.data.session; });
  }

  // Only allow same-site relative paths as ?next= targets.
  function safeNext(v) {
    return v && /^\/(?!\/)[\w\-./?=&%#]*$/.test(v) ? v : '/my-courses.html';
  }

  function requireLogin() {
    return session().then(function (s) {
      if (!s) {
        location.replace('/login.html?next=' + encodeURIComponent(location.pathname + location.search));
        return new Promise(function () {});
      }
      return s;
    });
  }

  function api(path, opts) {
    opts = opts || {};
    return session().then(function (s) {
      var headers = { 'Content-Type': 'application/json' };
      if (s) headers.Authorization = 'Bearer ' + s.access_token;
      return fetch(path, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) { var e = new Error(data.error || ('Error ' + r.status)); e.status = r.status; e.data = data; throw e; }
        return data;
      });
    });
  }

  function loadScript(src) {
    return new Promise(function (res, rej) {
      if (document.querySelector('script[src="' + src + '"]')) return res();
      var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = function () { rej(new Error('Could not load Razorpay. Please check your internet.')); };
      document.head.appendChild(s);
    });
  }

  // Buy a course: create order on server → Razorpay Checkout → verify on server → go to course.
  function buy(courseId, coupon) {
    return requireLogin().then(function () {
      return Promise.all([api('/api/create-order', { body: { course_id: courseId, coupon: coupon || undefined, vid: window.tgaVid } }), loadScript('https://checkout.razorpay.com/v1/checkout.js')]);
    }).then(function (r) {
      var o = r[0];
      return new Promise(function (resolve, reject) {
        var rzp = new window.Razorpay({
          key: o.key_id, order_id: o.order_id, amount: o.amount, currency: o.currency,
          name: 'The Growth Adda', description: o.course_title,
          prefill: { contact: OUR_PHONE, email: o.email }, theme: { color: '#f5b932' },
          handler: function (resp) {
            if (window.tgaTrack) tgaTrack('paid', courseId);
            api('/api/verify-payment', { body: resp }).then(function (v) { v.amount = o.amount / 100; v.resp = resp; resolve(v); }, reject);
          },
          modal: { ondismiss: function () { reject(Object.assign(new Error('Payment cancelled'), { cancelled: true })); } },
        });
        rzp.on('payment.failed', function (e) { reject(new Error((e.error && e.error.description) || 'Payment failed')); });
        rzp.open();
        if (window.tgaTrack) tgaTrack('order', courseId);
      });
    }).then(function (v) {
      // WhatsApp number still missing: the thank-you page asks for it (and counts the sale), then opens the course.
      if (v.need_phone && /^gem-(recorded|live)$/.test(v.course_id)) {
        try { localStorage.setItem('tga_paid', JSON.stringify(v.resp)); } catch (e) {}
        location.href = '/thank-you.html?c=' + v.course_id.slice(4) + '&v=' + v.amount + '&portal=1&oid=' + encodeURIComponent(v.resp.razorpay_order_id);
        return;
      }
      try { if (window.fbq) fbq('track', 'Purchase', { content_name: courseId, value: v.amount, currency: 'INR' }); } catch (e) {}
      location.href = '/learn.html?c=' + encodeURIComponent(v.course_id) + '&welcome=1';
    }, function (e) {
      if (e.data && e.data.already) { location.href = '/learn.html?c=' + encodeURIComponent(courseId); return; }
      if (!e.cancelled) throw e;
    });
  }

  function logout() {
    return ready().then(function (s) { return s.sb.auth.signOut(); }).then(function () { location.href = '/login.html'; });
  }

  function rupees(paise) {
    return '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  function toast(msg, bad) {
    var t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.className = ''; }, 4000);
  }

  // Fill the nav's right side: "email · My Courses · Admin · Logout".
  function nav(email, admin) {
    var el = document.getElementById('navRight');
    if (!el) return;
    el.innerHTML = (email ? '<span class="who">' + esc(email) + '</span>' : '') +
      '<a class="btn btn-sm btn-ghost" href="/my-courses.html">My Courses</a>' +
      (admin ? '<a class="btn btn-sm btn-ghost" href="/admin.html">Admin</a>' : '') +
      (email ? '<button class="btn btn-sm btn-ghost" id="logoutBtn">Logout</button>' : '<a class="btn btn-sm" href="/login.html">Login</a>');
    var b = document.getElementById('logoutBtn');
    if (b) b.onclick = logout;
  }

  window.TGA = { PHONE: OUR_PHONE, nav: nav, ready: ready, session: session, requireLogin: requireLogin, api: api, buy: buy, logout: logout, safeNext: safeNext, rupees: rupees, esc: esc, toast: toast };
})();
