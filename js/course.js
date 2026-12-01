// Shared course-page behaviour: curriculum accordion (if #mods exists), FAQ accordion, course-guide scroll-spy
// Curriculum data → accordion
(function () {
  var M = [
    ['GeM क्या है', 'Portal overview', [['Portal overview', 'GeM portal कैसे काम करता है'], ['Buyer-seller roles', 'कौन खरीदता है, कौन बेचता है'], ['Basic workflow', 'Order से payment तक का flow']]],
    ['Seller Registration', 'Step by step setup', [['Documents', 'PAN, bank, GST (अगर लागू हो), Aadhaar-linked mobile'], ['Verification', 'Verification के steps'], ['Profile setup', 'Seller profile पूरा करना']]],
    ['OEM vs Reseller', 'Roles और authorisation', [['Manufacturer की role', 'OEM कब और कैसे'], ['Dealer / Reseller', 'Reseller की role'], ['Authorisation', 'कब और क्यों माँगा जाता है']]],
    ['Product Listing & Categories', 'Catalogue बनाना', [['सही category', 'Product के लिए सही category चुनना'], ['Specifications', 'Specs सही भरना'], ['Catalogue', 'Listing live करना']]],
    ['Tenders खोजना', 'Relevant bids', [['Bids ढूंढना', 'अपने काम के tenders'], ['Filters', 'Category, state, value से filter']]],
    ['Eligibility पढ़ना', 'Tender की शर्तें', [['Turnover', 'Turnover requirement पढ़ना'], ['EMD / ePBG', 'EMD और ePBG समझना'], ['Experience', 'Past experience की शर्तें']]],
    ['Pre-Bid Meetings', 'Meeting की तैयारी', [['Meeting का मतलब', 'Pre-bid meeting क्यों होती है'], ['Questions तैयार करना', 'Buyer से सही सवाल पूछना']]],
    ['Pricing Strategy', 'सही rate', [['Costing', 'अपनी cost निकालना'], ['GST', 'Price में GST'], ['Competitive rates', 'Rate कैसे तय करें']]],
    ['Bid Submit करना', 'Submission checklist', [['Documents', 'कौन-से documents लगेंगे'], ['Format', 'सही format में upload'], ['Checklist', 'Submit से पहले final check']]],
    ['Order Fulfilment', 'Order मिलने के बाद', [['Delivery', 'Delivery process'], ['Invoice', 'Invoice बनाना'], ['Payment tracking', 'Payment track करना']]]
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
