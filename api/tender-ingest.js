// /api/tender-ingest — used by the "Save to TGA" Chrome extension (header X-TGA-Token) and the daily cron.
//   POST { action: 'bids', bids: [GeM listing rows], where: { state, city } | null } → save/refresh
//   POST { action: 'ping' }                                                         → token check
//   GET  ?cron=1  (Vercel Cron, Authorization: Bearer $CRON_SECRET)                 → daily alert emails
// The extension only sends what GeM's own page already showed to a person browsing it. "where" is the
// Consignee Location that person searched for on GeM, so it is the bids' delivery place.
const { env, json, handler, readJson, httpError, db, safeEqual } = require('./_lib');
const T = require('./_tenders');

function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-TGA-Token');
  res.setHeader('Access-Control-Max-Age', '86400');
}

const actions = {
  async bids(body, who) {
    const list = (Array.isArray(body.bids) ? body.bids : []).slice(0, 100).map(T.fromGem).filter(Boolean);
    const skipped = (body.bids || []).length - list.length;
    if (!list.length) return { saved: 0, updated: 0, skipped };
    const place = T.placeFrom(body.where);
    const ids = list.map((t) => t.bid_id);
    const existing = await db(`tenders?select=bid_id,state,city,states,cities&bid_id=in.(${ids.join(',')})`);
    const had = new Map(existing.map((r) => [r.bid_id, r]));
    // New rows get saved_by and their group; known rows keep their group and gain the new place.
    const fresh = list.filter((t) => !had.has(t.bid_id)).map((t) => T.addPlace({ ...t, saved_by: who }, null, place));
    const old = list.filter((t) => had.has(t.bid_id)).map(({ category, ...t }) => T.addPlace(t, had.get(t.bid_id), place));
    if (fresh.length) await db('tenders?on_conflict=bid_id', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: fresh });
    if (old.length) await db('tenders?on_conflict=bid_id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: old });
    return { saved: fresh.length, updated: old.length, skipped, place };
  },

  async ping() {
    return { ok: true };
  },
};

module.exports = async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  return handler(['GET', 'POST'], async (req, res) => {
    if (req.method === 'GET') {
      const secret = env('CRON_SECRET');
      if (!secret || !safeEqual(req.headers.authorization, 'Bearer ' + secret)) throw httpError(401, 'Not allowed');
      return json(res, 200, await T.sendAlerts());
    }
    const token = await T.checkToken(req);
    const body = await readJson(req);
    const fn = actions[body.action];
    if (!fn) throw httpError(400, 'Unknown action');
    json(res, 200, await fn(body, 'ext:' + (token.label || token.id)));
  })(req, res);
};
