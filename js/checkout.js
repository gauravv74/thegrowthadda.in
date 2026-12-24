/* Fast "Buy Now": no login and no form first. Pay Now → Razorpay → thank-you page, which asks for the email
 * the course should go to. Needs Pay Now links like
 * <a data-checkout href="/my-courses.html?buy=<course id>[&coupon=CODE]">. Runs only when the portal is live;
 * otherwise the page's own fallback swaps in the old Razorpay Payment Button. */
(function () {
  'use strict';
  var cfgP = fetch('/api/config').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
  var NAMES = { 'gem-recorded': 'GeM Recorded Course', 'gem-live': 'GeM Live Course', 'gem-masterclass': 'LIVE GeM Masterclass' };
  var KEY = 'tga_buyer_email';
  // Razorpay always wants a mobile number and shows a whole screen for it. With our own number filled in it goes
  // straight to the payment options. The buyer's real number is asked on the thank-you page.
  // The server ignores this number (OUR_PHONE in api/_lib.js): keep both the same.
  var OUR_PHONE = '+918007974088';
  // Speed: connect to Razorpay and load its script as soon as the page is idle, not after the click.
  ['https://checkout.razorpay.com', 'https://api.razorpay.com'].forEach(function (h) {
    var l = document.createElement('link'); l.rel = 'preconnect'; l.href = h; document.head.appendChild(l);
  });
  var idle = window.requestIdleCallback || function (f) { setTimeout(f, 1500); };
  cfgP.then(function (c) { if (c.portalReady) idle(function () { loadRzp().catch(function () {}); warm(); }); });
  // Wake the payment functions (cold start) before the click.
  function warm() { ['/api/create-order', '/api/verify-payment'].forEach(function (u) { fetch(u, { method: 'GET' }).catch(function () {}); }); }

  function loadRzp() {
    return new Promise(function (res, rej) {
      if (window.Razorpay) return res();
      var s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.onload = res; s.onerror = function () { rej(new Error('Razorpay load nahi hua. Internet check karke dobara try kariye.')); };
      document.head.appendChild(s);
    });
  }
  function post(path, body) {
    return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || 'Kuch galat hua, dobara try kariye'); e.data = d; throw e; } return d; }); });
  }

  var css = document.createElement('style');
  css.textContent = '.bx-back{position:fixed;inset:0;background:rgba(10,14,30,.55);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px}' +
    '.bx{background:#fff;border-radius:18px;max-width:400px;width:100%;padding:24px 20px;box-shadow:0 20px 60px rgba(0,0,0,.25);font-family:inherit;text-align:center}' +
    '.bx p{margin:0;font-size:1rem;line-height:1.5}.bx .btn{width:100%;justify-content:center;margin-top:14px}' +
    '.bx .bx-l{border:0;background:none;color:#666;font:inherit;font-size:.9rem;margin-top:14px;text-decoration:underline;cursor:pointer}' +
    '.bx .bx-s{width:34px;height:34px;margin:0 auto 12px;border:4px solid #eee;border-top-color:#f2b63c;border-radius:50%;animation:bxs .8s linear infinite}@keyframes bxs{to{transform:rotate(360deg)}}';
  document.head.appendChild(css);

  function cookie(n) { return (document.cookie.match('(?:^|; )' + n + '=([^;]*)') || [])[1]; }
  // fbc is missing when the pixel is slow or blocked; the ad click id is still in the URL.
  function fbc() { var c = new URLSearchParams(location.search).get('fbclid'); return cookie('_fbc') || (c ? 'fb.1.' + Date.now() + '.' + c : undefined); }
  function saved() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }

  var back = null;
  function close() { if (back) { back.remove(); back = null; } }
  function box(html) {
    close();
    back = document.createElement('div'); back.className = 'bx-back';
    back.innerHTML = '<div class="bx" role="dialog" aria-live="polite">' + html + '</div>';
    document.body.appendChild(back);
    return back;
  }

  // Pay first: no email or login before Razorpay. The thank-you page asks where to send the course.
  function open(a, skipEmail) {
    var url = new URL(a.getAttribute('href'), location.origin);
    var course = url.searchParams.get('buy'), coupon = url.searchParams.get('coupon') || '';
    var email = skipEmail ? '' : saved();
    box('<div class="bx-s"></div><p>Payment khul raha hai…</p>');
    Promise.all([post('/api/create-order', { course_id: course, coupon: coupon || undefined, email: email || undefined, fbp: cookie('_fbp'), fbc: fbc() }), loadRzp()]).then(function (r) {
      var o = r[0], paid = false;
      close();
      var rzp = new window.Razorpay({
        key: o.key_id, order_id: o.order_id, amount: o.amount, currency: o.currency,
        name: 'The Growth Adda', description: o.course_title,
        prefill: { contact: OUR_PHONE, email: o.email || undefined }, theme: { color: '#f2b63c' },
        notes: { course_id: course },
        handler: function (resp) {
          if (paid) return; paid = true;
          if (window.tgaTrack) tgaTrack('paid', course);
          box('<div class="bx-s"></div><p>Payment ho gaya ✅ Course khul raha hai…</p>');
          // Kept until the buyer gives an email, so a reload of the thank-you page can still finish it.
          try { localStorage.setItem('tga_paid', JSON.stringify(resp)); } catch (e) {}
          var go = function () { location.href = '/thank-you.html?c=' + (course === 'gem-recorded' ? 'recorded' : course === 'gem-masterclass' ? 'masterclass' : 'live') + '&v=' + (o.amount / 100) + '&portal=1&oid=' + encodeURIComponent(o.order_id); };
          post('/api/verify-payment', resp).then(go, go);
        },
      });
      rzp.on('payment.failed', function (x) { if (window.console) console.warn('payment failed', x.error && x.error.reason); }); // Razorpay shows its own retry screen
      rzp.open();
      if (window.tgaTrack) tgaTrack('order', course);
    }).catch(function (x) {
      var owned = x.data && x.data.already;
      var b = box('<p></p>' + (owned
        ? '<a class="btn btn-lg" href="/login.html?next=' + encodeURIComponent('/learn.html?c=' + course) + '">Login karke dekhiye →</a><button type="button" class="bx-l" data-other>Doosre email ke liye khareedna hai</button>'
        : '<button type="button" class="btn btn-lg" data-retry>Dobara try kariye</button><button type="button" class="bx-l" data-close>Band kariye</button>'));
      b.querySelector('p').textContent = owned ? 'Ye course ' + email + ' pe pehle se hai.' : x.message;
      b.onclick = function (e) {
        var t = e.target;
        if (t.hasAttribute('data-other')) open(a, true);
        else if (t.hasAttribute('data-retry')) open(a, skipEmail);
        else if (t.hasAttribute('data-close') || t === b) close();
      };
    });
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-checkout]');
    if (!a || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    cfgP.then(function (c) {
      if (c.portalReady && !/[?&]rzpfallback=1/.test(location.search)) open(a);
      else location.href = a.getAttribute('href');
    });
  });
})();
