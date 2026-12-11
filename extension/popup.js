var DEF = { site: 'https://thegrowthadda.peerpays.in', token: '' };
var $ = function (id) { return document.getElementById(id); };
chrome.storage.sync.get(DEF, function (c) { $('site').value = c.site; $('token').value = c.token; });
$('save').onclick = function () {
  var site = $('site').value.trim().replace(/\/+$/, '') || DEF.site, token = $('token').value.trim();
  var msg = $('msg'); msg.className = ''; msg.textContent = 'Checking…';
  chrome.storage.sync.set({ site: site, token: token }, function () {
    fetch(site + '/api/tender-ingest', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-TGA-Token': token }, body: '{"action":"ping"}' })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || r.status); return d; }); })
      .then(function (d) { msg.className = 'ok'; msg.textContent = '✓ Connected' + (d.ai ? '' : ' (AI key abhi nahi lagi)'); },
        function (e) { msg.className = 'bad'; msg.textContent = '✗ ' + e.message; });
  });
};
