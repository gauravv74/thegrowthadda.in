// POST /api/beacon — first-party site analytics (page views, clicks). Sent by js/track.js with
// navigator.sendBeacon as plain text, so there is no CORS preflight. Stored in Supabase "site_events"
// (supabase/analytics.sql). No IP address is stored. Read by admins in /admin.html → Analytics.
const { handler, readRaw, db } = require('./_lib');
const A = require('./_analytics');

const hits = new Map(); // per-instance rate limit, enough to stop one script flooding the table
function allow(ip) {
  const now = Date.now(), list = (hits.get(ip) || []).filter((t) => t > now - 600000);
  if (list.length >= 240) return false;
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return true;
}

module.exports = handler(['POST'], async (req, res) => {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  let body = {};
  try { body = JSON.parse(await readRaw(req) || '{}'); } catch { body = {}; }
  const row = allow(ip) && A.toRow(body, req.headers['user-agent'] || '');
  if (row) {
    try { await db('site_events', { method: 'POST', prefer: 'return=minimal', body: row }); }
    catch (e) { console.error('[beacon]', e.message.slice(0, 200)); } // table missing etc.: never an error for the visitor
  }
  res.statusCode = 204; res.end();
});
