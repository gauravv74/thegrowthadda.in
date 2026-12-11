// "Save to TGA" panel on bidplus.gem.gov.in. Saves the bids on the page you are looking at to
// The Growth Adda, with the Consignee Location you searched for (Advance Search). Nothing runs until
// you click, unless you turn on "Jo page kholu, apne aap save karo".
(function () {
  'use strict';
  if (window.__tgaPanel) return;
  window.__tgaPanel = true;

  var cfg = { site: 'https://thegrowthadda.peerpays.in', token: '', auto: false };
  var page = { docs: [], total: 0, where: null };
  var busy = false, savedPages = {};

  var css = '#tga-p{position:fixed;right:16px;bottom:16px;z-index:2147483646;width:300px;background:#0f1428;color:#fff;border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.35);font:13px/1.45 system-ui,-apple-system,Segoe UI,Arial,sans-serif;overflow:hidden}' +
    '#tga-p *{box-sizing:border-box}#tga-p .h{display:flex;align-items:center;gap:8px;padding:12px 14px;background:linear-gradient(135deg,#f2b63c,#ffd25a);color:#1d2540;font-weight:800}' +
    '#tga-p .h b{flex:1}#tga-p .h button{border:0;background:rgba(0,0,0,.12);color:#1d2540;border-radius:8px;width:24px;height:24px;cursor:pointer;font-weight:900}' +
    '#tga-p .b{padding:12px 14px}#tga-p .n{font-size:22px;font-weight:800;line-height:1.1}#tga-p .s{color:#a9b0cc;font-size:12px}' +
    '#tga-p label{display:flex;gap:8px;align-items:center;margin:8px 0 0;color:#dfe3f3;cursor:pointer}#tga-p input{accent-color:#f2b63c}' +
    '#tga-p .go{margin-top:10px;width:100%;border:0;border-radius:10px;padding:10px;background:#f2b63c;color:#1d2540;font-weight:800;font-size:14px;cursor:pointer}' +
    '#tga-p .go[disabled]{opacity:.5;cursor:default}#tga-p .log{margin-top:10px;max-height:150px;overflow:auto;font-size:12px;color:#c8cde3}' +
    '#tga-p .log div{padding:2px 0;border-top:1px solid rgba(255,255,255,.06)}#tga-p .ok{color:#7ee2a0}#tga-p .bad{color:#ff9b9b}' +
    '#tga-p.min .b{display:none}#tga-p a{color:#ffd25a}#tga-p .w{margin-top:8px;padding:7px 9px;border-radius:9px;background:rgba(255,255,255,.07);font-size:12px}#tga-p .w.on{background:rgba(126,226,160,.14);color:#bff3d0}';
  var st = document.createElement('style'); st.textContent = css; document.documentElement.appendChild(st);

  var el = document.createElement('div'); el.id = 'tga-p';
  el.innerHTML = '<div class="h"><span>📑</span><b>Save to TGA</b><button title="Chhota karo">–</button></div>' +
    '<div class="b"><div class="n" id="tga-n">0 bids</div><div class="s" id="tga-s">Bid list khulne ka wait…</div>' +
    '<div class="w" id="tga-w"></div>' +
    '<label><input type="checkbox" id="tga-auto"> Jo page kholu, apne aap save karo</label>' +
    '<button class="go" id="tga-go" disabled>Save this page</button><div class="log" id="tga-log"></div></div>';
  document.documentElement.appendChild(el);
  var $ = function (id) { return document.getElementById(id); };
  el.querySelector('.h button').onclick = function () { el.classList.toggle('min'); this.textContent = el.classList.contains('min') ? '+' : '–'; };

  function log(msg, cls) {
    var d = document.createElement('div'); d.textContent = msg; if (cls) d.className = cls;
    var l = $('tga-log'); l.insertBefore(d, l.firstChild);
    while (l.children.length > 40) l.removeChild(l.lastChild);
  }
  var normal = function (docs) { return docs.filter(function (d) { return /\/B\//.test(String((d.b_bid_number || [])[0] || '')); }); };
  function show() {
    var n = normal(page.docs).length;
    $('tga-n').textContent = page.docs.length + ' bids on this page';
    $('tga-s').textContent = n + ' normal bids (reverse auctions skip honge)' + (page.total ? ' · GeM total ' + Number(page.total).toLocaleString('en-IN') : '');
    if (page.docs.length && !n) $('tga-s').textContent = 'Is page pe sirf Reverse Auctions (RA) hain. Sort mein "Bid Start Date: Latest" chuno, naye bids upar aayenge.';
    var w = page.where;
    $('tga-w').className = 'w' + (w ? ' on' : '');
    $('tga-w').innerHTML = w ? '📍 Location: <b>' + esc(w.city ? w.city + ', ' : '') + esc(w.state) + '</b>' : '📍 Location nahi pata. <a href="/advance-search">Advance Search</a> → Consignee Location se search karo.';
    $('tga-go').disabled = busy || !n || !cfg.token;
    if (!cfg.token) $('tga-s').innerHTML = 'Pehle extension icon pe click karke <b>token</b> daalo.';
  }

  function esc(s) { return String(s || '').replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  chrome.storage.sync.get(cfg, function (c) {
    cfg = c; $('tga-auto').checked = !!cfg.auto; show();
  });
  chrome.storage.onChanged.addListener(function (ch) { for (var k in ch) cfg[k] = ch[k].newValue; show(); });
  $('tga-auto').onchange = function () { chrome.storage.sync.set({ auto: this.checked }); };

  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || e.data.tga !== 'bids') return;
    page = { docs: e.data.docs || [], total: e.data.total || 0, where: e.data.where || null };
    show();
    var key = page.docs.map(function (d) { return d.id; }).join(',');
    if (cfg.auto && cfg.token && key && !savedPages[key]) savePage();
  });
  $('tga-go').onclick = savePage;

  function api(body) {
    return fetch(cfg.site.replace(/\/+$/, '') + '/api/tender-ingest', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-TGA-Token': cfg.token }, body: JSON.stringify(body),
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || 'Error ' + r.status); return d; }); });
  }

  function savePage() {
    if (busy || !cfg.token) return;
    var docs = page.docs.slice(), where = page.where, key = docs.map(function (d) { return d.id; }).join(',');
    busy = true; savedPages[key] = true; show();
    log('Saving ' + normal(docs).length + ' bids' + (where ? ' · ' + where.state : '') + '…');
    api({ action: 'bids', bids: docs, where: where }).then(function (r) {
      log('✓ ' + r.saved + ' naye, ' + (r.updated || 0) + ' pehle se the' + (r.place ? ' · 📍 ' + r.place.state : ''), 'ok');
    }).catch(function (e) {
      log('❌ ' + e.message, 'bad');
    }).then(function () {
      busy = false; show();
    });
  }
})();
