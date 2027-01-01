/* Fast "Buy Now": no login and no form first. Pay Now → Razorpay → thank-you page, which asks for the email
 * the course should go to. Needs Pay Now links like
 * <a data-checkout href="/my-courses.html?buy=<course id>[&coupon=CODE]">. Runs only when the portal is live;
 * otherwise the page's own fallback swaps in the old Razorpay Payment Button. */
(function () {
  'use strict';
  var cfgP = fetch('/api/config').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
  var NAMES = { 'gem-recorded': 'GeM Recorded Course', 'gem-live': 'GeM Live Course', 'gem-masterclass': 'LIVE GeM Masterclass' };
  var FILING = /^tender-(product|service)$/;  // "hum tender bhar denge": nothing to unlock after payment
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
  // The tender this filing page was opened from (js/filing.js).
  function filingTender() { try { return JSON.parse(sessionStorage.getItem('tf_t')).id; } catch (e) {} }
  function post(path, body) {
    return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || 'Kuch galat hua, dobara try kariye'); e.data = d; throw e; } return d; }); });
  }

  var css = document.createElement('style');
  css.textContent = '.bx-back{position:fixed;inset:0;background:rgba(10,14,30,.55);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px}' +
    '.bx{background:#fff;border-radius:18px;max-width:400px;width:100%;padding:24px 20px;box-shadow:0 20px 60px rgba(0,0,0,.25);font-family:inherit;text-align:center}' +
    '.bx p{margin:0;font-size:1rem;line-height:1.5}.bx .btn{width:100%;justify-content:center;margin-top:14px}' +
    '.bx .bx-l{border:0;background:none;color:#666;font:inherit;font-size:.9rem;margin-top:14px;text-decoration:underline;cursor:pointer}' +
    '.bx .bx-s{width:34px;height:34px;margin:0 auto 12px;border:4px solid #eee;border-top-color:#f5b932;border-radius:50%;animation:bxs .8s linear infinite}@keyframes bxs{to{transform:rotate(360deg)}}';
  css.textContent += '.rx-back{position:fixed;inset:0;background:rgba(10,14,30,.6);display:flex;align-items:flex-end;justify-content:center;z-index:9999}' +
    '.rx{position:relative;background:#fff;color:#18181b;border-radius:22px 22px 0 0;max-width:460px;width:100%;max-height:92vh;overflow:auto;padding:22px 20px calc(18px + env(safe-area-inset-bottom));font-family:inherit;box-shadow:0 -12px 50px rgba(0,0,0,.3);animation:rxu .25s ease-out}' +
    '@keyframes rxu{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}@media(min-width:560px){.rx-back{align-items:center;padding:16px}.rx{border-radius:22px}}@media(prefers-reduced-motion:reduce){.rx{animation:none}}' +
    '.rx-x{position:absolute;top:8px;right:8px;width:44px;height:44px;border:0;background:none;font-size:26px;line-height:1;color:#57534e;cursor:pointer}' +
    '.rx h2{margin:0 36px 6px 0;font-size:1.3rem;line-height:1.25;font-weight:900}.rx-sub{margin:0;color:#57534e;font-size:.95rem;line-height:1.45}' +
    '.rx ul{list-style:none;margin:14px 0 0;padding:12px 14px;background:#fff8e6;border:1px solid rgba(245,185,50,.45);border-radius:14px;display:grid;gap:7px;font-size:.93rem;line-height:1.4}.rx li{display:flex;gap:8px}' +
    '.rx .btn{display:flex;width:100%;justify-content:center;margin-top:14px;font-size:1.08rem;padding:.95rem 1rem}' +
    '.rx-l{display:block;width:100%;min-height:44px;margin-top:6px;border:0;background:none;color:#3f3f46;font:inherit;font-size:.92rem;font-weight:700;text-decoration:underline;cursor:pointer}' +
    '.rx-n{margin:4px 0 0;font-size:.8rem;line-height:1.45;color:#57534e;text-align:center}';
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

  // Opens Razorpay for an order. A second try uses the same order, so no new one is made.
  function launch(o, course) {
    var paid = false, failed = null;
    var rzp = new window.Razorpay({
      key: o.key_id, order_id: o.order_id, amount: o.amount, currency: o.currency,
      name: 'The Growth Adda', description: o.course_title,
      prefill: { contact: OUR_PHONE, email: o.email || undefined }, theme: { color: '#f5b932' },
      notes: { course_id: course },
      handler: function (resp) {
        if (paid) return; paid = true;
        if (window.tgaTrack) tgaTrack('paid', course);
        box('<div class="bx-s"></div><p>Payment ho gaya ✅ ' + (FILING.test(course) ? 'Ek second…' : 'Course khul raha hai…') + '</p>');
        // Kept until the buyer gives an email, so a reload of the thank-you page can still finish it.
        try { localStorage.setItem('tga_paid', JSON.stringify(resp)); } catch (e) {}
        var go = function () { location.href = '/thank-you.html?c=' + (FILING.test(course) ? course : course === 'gem-recorded' ? 'recorded' : course === 'gem-masterclass' ? 'masterclass' : 'live') + '&v=' + (o.amount / 100) + '&portal=1&oid=' + encodeURIComponent(o.order_id); };
        post('/api/verify-payment', resp).then(go, go);
      },
      modal: { ondismiss: function () { if (!paid) recover(o, course, failed); } },
    });
    // Razorpay shows its own retry screen first; ours comes only if the buyer closes the window.
    rzp.on('payment.failed', function (x) { failed = x.error || {}; if (window.tgaTrack) tgaTrack('click', 'Payment fail: ' + (failed.reason || 'unknown')); });
    rzp.open();
    if (window.tgaTrack) tgaTrack('order', course);
  }

  // Payment window closed without paying: say what happened and offer one tap back in. At most twice per page.
  var shown = 0;
  function recover(o, course, failed) {
    if (window.tgaTrack) tgaTrack('click', failed ? 'Payment window closed after fail' : 'Payment window closed');
    if (++shown > 2) return;
    var price = '₹' + (o.amount / 100).toLocaleString('en-IN'), faq = document.getElementById('faq');
    var low = failed && /insufficient/.test(failed.reason || '');
    var points = failed ? ['📱|UPI atka? <b>Doosre UPI app</b> se try kariye (GPay, PhonePe, Paytm)', '💳|Ya <b>card / net banking</b> chuniye']
      : course === 'gem-recorded' ? ['⚡|Payment ke <b>turant baad</b> course ka link email pe', '♾️|<b>Lifetime access</b>, jab chahein dekhiye', '✅|Ek hi baar ' + price + ', baad mein kuch nahi']
      : FILING.test(course) ? ['📄|Payment ke baad <b>tender number WhatsApp par</b> bhejiye, bid hum bharenge', '✅|Ek tender bharne ki fees ' + price]
      : ['✅|Ek hi baar ' + price + ', koi extra charge nahi'];
    close();
    var from = document.activeElement;
    back = document.createElement('div'); back.className = 'rx-back';
    back.innerHTML = '<div class="rx" role="dialog" aria-modal="true" aria-labelledby="rxT"><button type="button" class="rx-x" aria-label="Band kariye" data-close>×</button>' +
      '<h2 id="rxT">' + (failed ? 'Payment poora nahi hua' : 'Payment abhi baaki hai') + '</h2>' +
      '<p class="rx-sub">' + (low ? 'Account mein balance kam tha. Doosre account ya app se try kariye.' : failed ? 'Bank ya UPI app se jawab time pe nahi aaya. Aisa kabhi kabhi hota hai.' : 'Aapka order ready hai. Bas payment karna baaki hai.') + '</p>' +
      '<ul>' + points.map(function (x) { x = x.split('|'); return '<li><span aria-hidden="true">' + x[0] + '</span><span>' + x[1] + '</span></li>'; }).join('') + '</ul>' +
      '<button type="button" class="btn btn-lg" data-retry data-track="Popup: ' + (failed ? 'dobara try' : 'payment poora') + '">' + (failed ? 'Dobara try kariye' : 'Payment poora kariye') + ' · ' + price + ' →</button>' +
      (faq ? '<button type="button" class="rx-l" data-faq data-track="Popup: sawaal">Koi sawaal hai? Jawab yahan dekhiye</button>' : '') +
      '<p class="rx-n">' + (failed ? 'Paise kat gaye hain toh dobara pay mat kariye. <a href="https://wa.me/918007974088" target="_blank" rel="noopener" style="text-decoration:underline">Hume batayein</a>' : '🔒 Razorpay secure checkout · UPI / Card / Net Banking') + '</p></div>';
    document.body.appendChild(back);
    var el = back, esc = function (e) { if (e.key === 'Escape') bye(); };
    function bye() { document.removeEventListener('keydown', esc); if (back === el) close(); if (from && from.focus) from.focus({ preventScroll: true }); }
    document.addEventListener('keydown', esc);
    el.querySelector('[data-retry]').focus({ preventScroll: true });
    el.addEventListener('click', function (e) {
      var t = e.target;
      if (t.hasAttribute('data-retry')) { bye(); launch(o, course); }
      else if (t.hasAttribute('data-faq')) { bye(); faq.scrollIntoView({ behavior: 'smooth' }); }
      else if (t.hasAttribute('data-close') || t === el) bye();
    });
  }

  // Pay first: no email or login before Razorpay. The thank-you page asks where to send the course.
  function open(a, skipEmail) {
    var url = new URL(a.getAttribute('href'), location.origin);
    var course = url.searchParams.get('buy'), coupon = url.searchParams.get('coupon') || '';
    var email = skipEmail ? '' : saved();
    box('<div class="bx-s"></div><p>Payment khul raha hai…</p>');
    Promise.all([post('/api/create-order', { course_id: course, coupon: coupon || undefined, email: email || undefined, fbp: cookie('_fbp'), fbc: fbc(), vid: window.tgaVid, tender: FILING.test(course) ? filingTender() : undefined }), loadRzp()]).then(function (r) {
      close();
      launch(r[0], course);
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
