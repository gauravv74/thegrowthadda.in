// Runs inside the GeM page. When the page itself loads its bid list, pass a copy of that list
// to panel.js, with the Consignee Location the person searched for (Advance Search), if any.
// It makes no requests of its own.
(function () {
  'use strict';
  var LIST = /\/(all-bids-data|search-bids|advance-search-data|bids-data)/;

  // GeM's Advance Search sends payload={"searchType":"con","state_name_con":"MAHARASHTRA","city_name_con":"PUNE",...}
  function whereFrom(body) {
    try {
      var raw = typeof body === 'string' ? body : body instanceof URLSearchParams ? body.toString() : '';
      if (!raw) return null;
      var p = new URLSearchParams(raw).get('payload');
      if (!p) return null;
      var j = JSON.parse(p);
      if (j.searchType !== 'con' || !j.state_name_con) return null;
      return { state: String(j.state_name_con), city: j.city_name_con ? String(j.city_name_con) : '' };
    } catch (e) { return null; }
  }

  function share(url, text, where) {
    try {
      var d = JSON.parse(text);
      var docs = d && d.response && d.response.response && d.response.response.docs;
      if (Array.isArray(docs)) window.postMessage({ tga: 'bids', url: String(url), docs: docs, total: d.response.response.numFound, where: where }, location.origin);
    } catch (e) { /* not a bid list */ }
  }
  var open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, url) { this.__tgaUrl = url; return open.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function (body) {
    var x = this;
    if (LIST.test(String(x.__tgaUrl || ''))) {
      var where = whereFrom(body);
      x.addEventListener('load', function () { if (x.status === 200) share(x.__tgaUrl, x.responseText, where); });
    }
    return send.apply(this, arguments);
  };
  var f = window.fetch;
  if (f) window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var p = f.apply(this, arguments);
    if (LIST.test(url)) {
      var where = whereFrom(init && init.body);
      p.then(function (r) { return r.clone().text(); }).then(function (t) { share(url, t, where); }).catch(function () {});
    }
    return p;
  };
})();
