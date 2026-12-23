/* Fast "Buy Now": no login and no form first. Pay Now → Razorpay → thank-you page, which asks for the email
 * the course should go to. Needs Pay Now links like
 * <a data-checkout href="/my-courses.html?buy=<course id>[&coupon=CODE]">. Runs only when the portal is live;
 * otherwise the page's own fallback swaps in the old Razorpay Payment Button. */
(function () {
  'use strict';
  var cfgP = fetch('/api/config').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
  var NAMES = { 'gem-recorded': 'GeM Recorded Course', 'gem-live': 'GeM Live Course', 'gem-masterclass': 'LIVE GeM Masterclass' };
  var KEY = 'tga_buyer_email';
  // false: buyers get the Razorpay window; ?pay=qr in the page URL shows the UPI QR checkout for testing.
  var QR_FOR_ALL = false;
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
    '.bx{position:relative;max-height:94vh;overflow:auto}.bx .bx-x{position:absolute;right:10px;top:6px;border:0;background:none;font-size:1.8rem;line-height:1;color:#888;cursor:pointer;padding:6px}' +
    '.bx .bx-t{display:block;padding:0 28px;font-size:1rem}.bx .bx-amt{font-size:2.1rem;font-weight:900;line-height:1.2;margin:2px 0 12px}.bx .bx-apps{display:grid;gap:9px}' +
    '.bx .bx-app{display:block;padding:14px;border-radius:12px;background:#1a2456;color:#fff;font-weight:800;text-decoration:none;font-size:1.02rem}.bx .bx-app:last-child:nth-child(4){background:#eef0f7;color:#1a2456}' +
    '.bx .bx-or{color:#666;font-size:.9rem;margin:14px 0 8px}' +
    '.bx .bx-qr{width:200px;height:200px;margin:0 auto;overflow:hidden;position:relative;border:1px solid #e3e3e3;border-radius:12px;background:#fff}.bx .bx-qr img{position:absolute;width:316px;max-width:none;left:-57px;top:-298px}' +
    '.bx .bx-w{font-size:.9rem;color:#444;margin-top:12px}.bx .bx-d{display:inline-block;width:9px;height:9px;border-radius:50%;background:#2FB463;animation:bxp 1s ease-in-out infinite alternate}@keyframes bxp{to{opacity:.25}}' +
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

  function thanks(course, amount, id) {
    location.href = '/thank-you.html?c=' + (course === 'gem-recorded' ? 'recorded' : course === 'gem-masterclass' ? 'masterclass' : 'live') + '&v=' + (amount / 100) + '&portal=1&oid=' + encodeURIComponent(id);
  }
  function owned(a, email, course, again) {
    var b = box('<p></p><a class="btn btn-lg" href="/login.html?next=' + encodeURIComponent('/learn.html?c=' + course) + '">Login karke dekhiye →</a><button type="button" class="bx-l" data-other>Doosre email ke liye khareedna hai</button>');
    b.querySelector('p').textContent = 'Ye course ' + email + ' pe pehle se hai.';
    b.onclick = function (e) { if (e.target.hasAttribute('data-other')) again(); else if (e.target === b) close(); };
  }

  // ── UPI QR: only the payment, nothing asked first. Paid → thank-you page asks for email and WhatsApp number. ──
  var QKEY = 'tga_qr', poll = null;
  function check(q) { return post('/api/verify-payment', { qr_id: q.qr_id, key: q.key }); }
  function done(q) {
    clearInterval(poll);
    try { localStorage.setItem('tga_paid', JSON.stringify({ qr_id: q.qr_id, key: q.key })); localStorage.removeItem(QKEY); } catch (e) {}
    thanks(q.course, q.amount, q.qr_id);
  }
  function openQr(a, skipEmail) {
    var url = new URL(a.getAttribute('href'), location.origin);
    var course = url.searchParams.get('buy'), coupon = url.searchParams.get('coupon') || '', email = skipEmail ? '' : saved();
    box('<div class="bx-s"></div><p>QR ban raha hai…</p>');
    post('/api/create-order', { qr: true, course_id: course, coupon: coupon || undefined, email: email || undefined, fbp: cookie('_fbp'), fbc: fbc() })
      .then(function (q) { q.course = course; q.until = Date.now() + q.seconds * 1000; try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch (e) {} sheet(a, q); })
      .catch(function (x) {
        if (x.data && x.data.already) return owned(a, email, course, function () { openQr(a, true); });
        open(a, skipEmail); // QR could not be made: use the normal Razorpay window
      });
  }
  function sheet(a, q) {
    var phone = /Android|iPhone|iPad/i.test(navigator.userAgent), ios = /iPhone|iPad/i.test(navigator.userAgent);
    var tail = q.upi ? q.upi.slice('upi://pay?'.length) : '', apps = [];
    if (phone && tail) apps = [['Google Pay', 'tez://upi/pay?'], ['PhonePe', 'phonepe://pay?'], ['Paytm', 'paytmmp://pay?']].concat(ios ? [] : [['Koi aur UPI app', 'upi://pay?']]);
    var b = box('<button type="button" class="bx-x" data-close aria-label="Band kariye">×</button><b class="bx-t"></b><div class="bx-amt">₹' + (q.amount / 100).toLocaleString('en-IN') + '</div>' +
      (apps.length ? '<div class="bx-apps">' + apps.map(function (x) { return '<a class="bx-app">' + x[0] + '</a>'; }).join('') + '</div><p class="bx-or">ya doosre phone se ye QR scan kariye</p>' : '<p class="bx-or">Kisi bhi UPI app se scan kariye</p>') +
      '<div class="bx-qr"><img alt="UPI QR code"></div><p class="bx-w"><span class="bx-d"></span> <span data-w>Payment ka wait kar rahe hain…</span></p>' +
      '<button type="button" class="bx-l" data-card>Card / Net Banking se pay kariye</button>');
    b.querySelector('.bx-t').textContent = q.course_title;
    b.querySelector('img').src = q.image;
    [].forEach.call(b.querySelectorAll('.bx-app'), function (el, i) { el.href = apps[i][1] + tail; });
    clearInterval(poll);
    var busy = false;
    function tick() {
      if (back !== b) return clearInterval(poll);
      if (Date.now() > q.until + 60000) {
        clearInterval(poll);
        var n = box('<p>Ye QR expire ho gaya.</p><button type="button" class="btn btn-lg" data-new>Naya QR banaiye</button><button type="button" class="bx-l" data-close>Band kariye</button>');
        n.onclick = function (e) { if (e.target.hasAttribute('data-new')) openQr(a); else if (e.target.hasAttribute('data-close')) close(); };
        return;
      }
      if (busy || document.hidden) return; busy = true;
      check(q).then(function (r) { if (r.paid) { b.querySelector('[data-w]').textContent = 'Payment ho gaya ✅'; done(q); } }).catch(function () {}).then(function () { busy = false; });
    }
    poll = setInterval(tick, 3000);
    b.onclick = function (e) {
      if (e.target.hasAttribute('data-card')) { clearInterval(poll); open(a); }
      else if (e.target.hasAttribute('data-close')) { clearInterval(poll); close(); }
    };
  }
  // Coming back from the UPI app can reload the page: if that QR was paid, carry on to the thank-you page.
  (function () {
    var q = null; try { q = JSON.parse(localStorage.getItem(QKEY) || 'null'); } catch (e) {}
    if (!q || !q.qr_id || Date.now() > q.until + 30 * 60000) return;
    check(q).then(function (r) { if (r.paid) done(q); }).catch(function () {});
  })();

  // Razorpay window (also Card / Net Banking): it asks for a mobile number itself; we ask for nothing.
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
        prefill: o.email ? { email: o.email } : {}, theme: { color: '#f2b63c' },
        notes: { course_id: course },
        handler: function (resp) {
          if (paid) return; paid = true;
          box('<div class="bx-s"></div><p>Payment ho gaya ✅ Course khul raha hai…</p>');
          // Kept until the buyer gives an email, so a reload of the thank-you page can still finish it.
          try { localStorage.setItem('tga_paid', JSON.stringify(resp)); } catch (e) {}
          var go = function () { thanks(course, o.amount, o.order_id); };
          post('/api/verify-payment', resp).then(go, go);
        },
      });
      rzp.on('payment.failed', function (x) { if (window.console) console.warn('payment failed', x.error && x.error.reason); }); // Razorpay shows its own retry screen
      rzp.open();
    }).catch(function (x) {
      if (x.data && x.data.already) return owned(a, email, course, function () { open(a, true); });
      var b = box('<p></p><button type="button" class="btn btn-lg" data-retry>Dobara try kariye</button><button type="button" class="bx-l" data-close>Band kariye</button>');
      b.querySelector('p').textContent = x.message;
      b.onclick = function (e) { var t = e.target; if (t.hasAttribute('data-retry')) open(a, skipEmail); else if (t.hasAttribute('data-close') || t === b) close(); };
    });
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-checkout]');
    if (!a || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    cfgP.then(function (c) {
      if (c.portalReady && !/[?&]rzpfallback=1/.test(location.search)) (QR_FOR_ALL || /[?&]pay=qr\b/.test(location.search) ? openQr : open)(a);
      else location.href = a.getAttribute('href');
    });
  });
})();
