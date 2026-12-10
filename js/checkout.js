/* Fast "Buy Now": no login first. Pay Now → one email box → Razorpay → course granted to that email
 * (access email is sent there) → thank-you page. Needs Pay Now links like
 * <a data-checkout href="/my-courses.html?buy=<course id>[&coupon=CODE]">. Runs only when the portal is live;
 * otherwise the page's own fallback swaps in the old Razorpay Payment Button. */
(function () {
  'use strict';
  var cfgP = fetch('/api/config').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
  var NAMES = { 'gem-recorded': 'GeM Recorded Course', 'gem-live': 'GeM Live Course', 'gem-masterclass': 'LIVE GeM Masterclass' };
  var KEY = 'tga_buyer_email';
  // Speed: connect to Razorpay and load its script as soon as the page is idle, not after the click.
  ['https://checkout.razorpay.com', 'https://api.razorpay.com'].forEach(function (h) {
    var l = document.createElement('link'); l.rel = 'preconnect'; l.href = h; document.head.appendChild(l);
  });
  var idle = window.requestIdleCallback || function (f) { setTimeout(f, 1500); };
  cfgP.then(function (c) { if (c.portalReady) idle(function () { loadRzp().catch(function () {}); }); });
  // Wake the payment functions (cold start) while the buyer is typing the email.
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
    '.bx{background:#fff;border-radius:18px;max-width:400px;width:100%;padding:24px 20px;box-shadow:0 20px 60px rgba(0,0,0,.25);font-family:inherit;position:relative}' +
    '.bx h3{margin:0 0 4px;font-size:1.2rem}.bx .bx-p{margin:0 0 16px;color:#666;font-size:.9rem}' +
    '.bx label{display:block;font-weight:700;font-size:.85rem;margin-bottom:6px}.bx input{width:100%;box-sizing:border-box;padding:.8rem;border:1.5px solid #d6d6d6;border-radius:10px;font:inherit;font-size:1rem}' +
    '.bx input:focus{outline:none;border-color:#f2b63c}.bx .btn{width:100%;justify-content:center;margin-top:14px}.bx small{display:block;color:#888;font-size:.78rem;margin-top:6px}' +
    '.bx .bx-err{color:#c62828;font-size:.85rem;margin:10px 0 0;min-height:1em}.bx .bx-x{position:absolute;right:10px;top:8px;border:0;background:none;font-size:1.6rem;line-height:1;cursor:pointer;color:#999}';
  document.head.appendChild(css);

  function open(a) {
    var url = new URL(a.getAttribute('href'), location.origin);
    var course = url.searchParams.get('buy'), coupon = url.searchParams.get('coupon') || '';
    var price = (a.textContent.match(/₹[\d,]+/) || [''])[0];
    var back = document.createElement('div'); back.className = 'bx-back';
    back.innerHTML = '<form class="bx" novalidate><button type="button" class="bx-x" aria-label="Close">×</button>' +
      '<h3>' + (NAMES[course] || 'Course') + (price ? ' · ' + price : '') + '</h3>' +
      '<p class="bx-p">Payment ke turant baad course ka access isi email pe aa jayega.</p>' +
      '<label for="bxEmail">Aapka email</label><input id="bxEmail" type="email" inputmode="email" autocomplete="email" placeholder="naam@gmail.com" required>' +
      '<small>Baad mein isi email se login karke course dekhenge (6-digit code, password nahi).</small>' +
      '<p class="bx-err" aria-live="polite"></p><button type="submit" class="btn btn-lg">Pay ' + price + ' →</button></form>';
    document.body.appendChild(back);
    var f = back.querySelector('form'), inp = f.querySelector('input'), err = f.querySelector('.bx-err'), btn = f.querySelector('button[type=submit]');
    try { inp.value = localStorage.getItem(KEY) || ''; } catch (e) {}
    function close() { back.remove(); }
    back.addEventListener('click', function (e) { if (e.target === back) close(); });
    f.querySelector('.bx-x').onclick = close;
    setTimeout(function () { inp.focus(); }, 50);
    loadRzp().catch(function () {});
    warm();

    f.onsubmit = function (e) {
      e.preventDefault();
      var email = inp.value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = 'Sahi email daaliye'; inp.focus(); return; }
      try { localStorage.setItem(KEY, email); } catch (x) {}
      btn.disabled = true; err.textContent = ''; btn.textContent = 'Payment khul raha hai…';
      Promise.all([post('/api/create-order', { course_id: course, coupon: coupon || undefined, email: email }), loadRzp()]).then(function (r) {
        var o = r[0];
        close();
        var rzp = new window.Razorpay({
          key: o.key_id, order_id: o.order_id, amount: o.amount, currency: o.currency,
          name: 'The Growth Adda', description: o.course_title,
          prefill: { email: o.email }, readonly: { email: true }, theme: { color: '#f2b63c' },
          notes: { course_id: course },
          handler: function (resp) {
            var go = function () { location.href = '/thank-you.html?c=' + (course === 'gem-recorded' ? 'recorded' : course === 'gem-masterclass' ? 'masterclass' : 'live') + '&v=' + (o.amount / 100) + '&portal=1'; };
            // The webhook also grants the course if this call fails, so always continue to the thank-you page.
            post('/api/verify-payment', resp).then(go, go);
          },
        });
        rzp.on('payment.failed', function (x) { alert((x.error && x.error.description) || 'Payment fail ho gaya. Dobara try kariye.'); });
        rzp.open();
      }, function (x) {
        btn.disabled = false; btn.textContent = 'Pay ' + price + ' →';
        err.innerHTML = x.data && x.data.already ? 'Ye course is email pe pehle se hai. <a href="/login.html?next=' + encodeURIComponent('/learn.html?c=' + course) + '">Login karke dekhiye →</a>' : x.message;
      });
    };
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
