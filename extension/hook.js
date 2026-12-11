// Runs inside the GeM page. When the page itself loads its bid list, pass a copy of that list
// to panel.js. It makes no requests of its own.
(function () {
  'use strict';
  var LIST = /\/(all-bids-data|search-bids|advance-search-data|bids-data)/;
  function share(url, text) {
    try {
      var d = JSON.parse(text);
      var docs = d && d.response && d.response.response && d.response.response.docs;
      if (Array.isArray(docs)) window.postMessage({ tga: 'bids', url: String(url), docs: docs, total: d.response.response.numFound }, location.origin);
    } catch (e) { /* not a bid list */ }
  }
  var open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, url) { this.__tgaUrl = url; return open.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    var x = this;
    if (LIST.test(String(x.__tgaUrl || ''))) x.addEventListener('load', function () { if (x.status === 200) share(x.__tgaUrl, x.responseText); });
    return send.apply(this, arguments);
  };
  var f = window.fetch;
  if (f) window.fetch = function (input) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var p = f.apply(this, arguments);
    if (LIST.test(url)) p.then(function (r) { return r.clone().text(); }).then(function (t) { share(url, t); }).catch(function () {});
    return p;
  };
})();
