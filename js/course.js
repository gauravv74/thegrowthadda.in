// Shared course-page behaviour: curriculum accordion (if #mods exists), FAQ accordion, course-guide scroll-spy
// Curriculum data → accordion
(function () {
  var M = [
    ['GeM kya hai', 'Portal overview', [['Portal overview', 'GeM portal kaise kaam karta hai'], ['Buyer-seller roles', 'Kaun khareedta hai, kaun bechta hai'], ['Basic workflow', 'Order se payment tak ka flow']]],
    ['Seller Registration', 'Step by step setup', [['Documents', 'PAN, bank, GST (agar laagu ho), Aadhaar-linked mobile'], ['Verification', 'Verification ke steps'], ['Profile setup', 'Seller profile poora karna']]],
    ['OEM vs Reseller', 'Roles aur authorisation', [['Manufacturer ka role', 'OEM kab aur kaise'], ['Dealer / Reseller', 'Reseller ka role'], ['Authorisation', 'Kab aur kyun maanga jata hai']]],
    ['Product Listing & Categories', 'Catalogue banana', [['Sahi category', 'Product ke liye sahi category chunna'], ['Specifications', 'Specs sahi bharna'], ['Catalogue', 'Listing live karna']]],
    ['Tenders khojna', 'Relevant bids', [['Bids dhoondhna', 'Apne kaam ke tenders'], ['Filters', 'Category, state, value se filter']]],
    ['Eligibility padhna', 'Tender ki sharten', [['Turnover', 'Turnover requirement padhna'], ['EMD / ePBG', 'EMD aur ePBG samajhna'], ['Experience', 'Past experience ki sharten']]],
    ['Pre-Bid Meetings', 'Meeting ki taiyari', [['Meeting ka matlab', 'Pre-bid meeting kyun hoti hai'], ['Questions taiyar karna', 'Buyer se sahi sawal poochna']]],
    ['Pricing Strategy', 'Sahi rate', [['Costing', 'Apni cost nikalna'], ['GST', 'Price mein GST'], ['Competitive rates', 'Rate kaise tay karein']]],
    ['Bid submit karna', 'Submission checklist', [['Documents', 'Kaunse documents lagenge'], ['Format', 'Sahi format mein upload'], ['Checklist', 'Submit se pehle final check']]],
    ['Order Fulfilment', 'Order milne ke baad', [['Delivery', 'Delivery process'], ['Invoice', 'Invoice banana'], ['Payment tracking', 'Payment track karna']]]
  ];
  var chev = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>';
  var html = M.map(function (m, i) {
    var lessons = m[2].map(function (l, j) {
      var first = i === 0 && j === 0;
      return '<div class="lesson"><span class="ico">' + (first ? '▶' : '📄') + '</span><div><strong>' + l[0] + (first ? ' <i>Intro</i>' : '') + '</strong><span>' + l[1] + '</span></div></div>';
    }).join('');
    return '<div class="mod' + (i === 0 ? ' open' : '') + '"><button class="mod-h" aria-expanded="' + (i === 0) + '"><span class="mod-n">' + (i + 1) + '</span><span class="mod-t">' + m[0] + '<small>' + m[1] + ' · ' + m[2].length + ' topics</small></span><span class="chev">' + chev + '</span></button><div class="mod-b"><div>' + lessons + '</div></div></div>';
  }).join('');
  var box = document.getElementById('mods'); if (!box) return; box.innerHTML = html;
  document.querySelectorAll('.mod-h').forEach(function (b) {
    b.addEventListener('click', function () {
      var open = b.parentElement.classList.toggle('open');
      b.setAttribute('aria-expanded', open);
    });
  });
})();

// FAQ accordion (one open at a time)
document.querySelectorAll('.faq-q').forEach(function (btn) {
  btn.addEventListener('click', function () {
    var item = btn.parentElement, wasOpen = item.classList.contains('open');
    document.querySelectorAll('.faq').forEach(function (f) { f.classList.remove('open'); f.querySelector('.faq-q').setAttribute('aria-expanded', 'false'); });
    if (!wasOpen) { item.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); }
  });
});

// Course guide scroll-spy
(function () {
  var links = Array.prototype.slice.call(document.querySelectorAll('.guide a'));
  var secs = links.map(function (a) { return document.querySelector(a.getAttribute('href')); });
  function spy() {
    var y = window.scrollY + 160, idx = 0;
    secs.forEach(function (s, i) { if (s && s.getBoundingClientRect().top + window.scrollY <= y) idx = i; });
    links.forEach(function (a, i) { a.classList.toggle('on', i === idx); });
  }
  window.addEventListener('scroll', spy, { passive: true }); spy();
})();
