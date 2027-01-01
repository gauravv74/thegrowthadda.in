// Tender filing pages opened from a tender (?t=<bid_id>): show that tender and carry it into the payment.
// Kept in sessionStorage for checkout.js and thank-you.html. Opened without ?t= → no tender attached.
(function () {
  var KEY = 'tf_t', id = (new URLSearchParams(location.search).get('t') || '').match(/^\d{1,12}$/);
  try { sessionStorage.removeItem(KEY); } catch (e) {}
  if (!id) return;
  id = id[0];
  [].forEach.call(document.querySelectorAll('.tf-sw a'), function (a) { a.href += '?t=' + id; });
  fetch('/api/tenders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'unlock_teaser', id: id }) })
    .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
    .then(function (d) {
      if (!d.tender || new Date(d.tender.end_at) <= new Date()) return;
      var title = String(d.tender.title || '').split(',')[0].trim().slice(0, 120), qty = Number(d.tender.quantity);
      if (!title) return;
      try { sessionStorage.setItem(KEY, JSON.stringify({ id: id, title: title })); } catch (e) { return; }
      var b = document.getElementById('tfMine');
      b.querySelector('b').textContent = title + (qty > 1 ? ' · ' + qty.toLocaleString('en-IN') : '');
      b.hidden = false;
      var s = document.querySelector('.tf-steps li:nth-child(2) div');
      s.querySelector('strong').textContent = 'WhatsApp par humse baat kijiye';
    }).catch(function () {});
})();
