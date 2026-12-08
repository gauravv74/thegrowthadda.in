/* Coupon box for course landing pages (portal checkout only).
 * Needs Pay Now links like <a data-checkout href="/my-courses.html?buy=<course id>">.
 * The server checks the code again when the order is created, so this only shows the new price.
 * ?coupon=CODE in the page URL applies it automatically (useful for reels / ads). */
(function () {
  'use strict';
  var links = [].slice.call(document.querySelectorAll('a[data-checkout]'));
  if (!links.length) return;
  var m = /[?&]buy=([\w-]+)/.exec(links[0].getAttribute('href') || '');
  if (!m) return;
  var courseId = m[1];
  var boxes = [];

  function rs(p) { return '₹' + (p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }

  function setPrice(d) {
    window.TGA_PRICE = d.amount_paise / 100;
    links.forEach(function (a) {
      var url = new URL(a.getAttribute('href'), location.origin);
      url.searchParams.set('coupon', d.code);
      a.setAttribute('href', url.pathname + url.search);
      a.textContent = 'Pay Now · ' + rs(d.amount_paise) + ' →';
    });
    [].forEach.call(document.querySelectorAll('.pbig, .eprice strong, .mbar strong'), function (el) {
      el.innerHTML = '<s class="was">' + rs(d.price_paise) + '</s> ' + rs(d.amount_paise);
    });
    boxes.forEach(function (b) {
      b.input.value = d.code;
      b.input.disabled = b.btn.disabled = true;
      b.form.hidden = false; b.toggle.hidden = true;
      b.msg.className = 'cp-msg ok';
      b.msg.textContent = '✓ ' + d.code + ' lag gaya: ' + rs(d.off_paise) + ' off';
    });
  }

  function apply(code, box) {
    code = String(code || '').trim().toUpperCase();
    if (!code) { if (box) { box.msg.className = 'cp-msg bad'; box.msg.textContent = 'Coupon code daaliye'; } return; }
    if (box) { box.btn.disabled = true; box.msg.className = 'cp-msg'; box.msg.textContent = 'Check ho raha hai…'; }
    fetch('/api/coupon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ course_id: courseId, code: code }) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Coupon nahi chala'); return d; }); })
      .then(setPrice, function (e) {
        if (!box) return;
        box.btn.disabled = false;
        box.msg.className = 'cp-msg bad'; box.msg.textContent = e.message;
      });
  }

  function addBox(anchorEl) {
    var wrap = document.createElement('div');
    wrap.className = 'coupon';
    wrap.innerHTML = '<button type="button" class="cp-toggle">🏷️ Coupon code hai?</button>' +
      '<form class="cp-form" hidden><input type="text" placeholder="Coupon code" autocomplete="off" autocapitalize="characters" maxlength="30" aria-label="Coupon code">' +
      '<button type="submit" class="btn btn-sm">Apply</button></form><p class="cp-msg" aria-live="polite"></p>';
    anchorEl.parentNode.insertBefore(wrap, anchorEl.nextSibling);
    var b = { form: wrap.querySelector('form'), input: wrap.querySelector('input'), btn: wrap.querySelector('form button'), msg: wrap.querySelector('.cp-msg'), toggle: wrap.querySelector('.cp-toggle') };
    b.toggle.onclick = function () { b.toggle.hidden = true; b.form.hidden = false; b.input.focus(); };
    b.form.onsubmit = function (e) { e.preventDefault(); apply(b.input.value, b); };
    boxes.push(b);
  }

  fetch('/api/config').then(function (r) { return r.ok ? r.json() : {}; }).then(function (c) {
    if (!c.portalReady || /[?&]rzpfallback=1/.test(location.search)) return; // old Payment Button: no coupons
    links.forEach(function (a) { var rzp = a.closest('.rzp'); if (rzp && !a.closest('.mbar')) addBox(rzp); });
    var q = new URLSearchParams(location.search).get('coupon');
    if (q) apply(q, boxes[0]);
  }, function () {});
})();
