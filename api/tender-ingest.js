// /api/tender-ingest — used by the "Save to TGA" Chrome extension (header X-TGA-Token) and the daily cron.
//   POST { action: 'bids', bids: [GeM listing rows] }  → save/refresh; returns bids still missing a PDF
//   POST { action: 'pdf_url', bid_id }                → presigned PUT for our copy of the bid PDF
//   POST { action: 'pdf_done', bid_id }               → mark PDF saved, then the AI reads it (up to ~1-2 min)
//   POST { action: 'analyze', bid_id }                → read again
//   GET  ?cron=1  (Vercel Cron, Authorization: Bearer $CRON_SECRET) → daily alert emails
// The extension only sends what GeM's own page already showed to a person browsing it.
const { env, json, handler, readJson, httpError, db, q, safeEqual, ociObjectUrl } = require('./_lib');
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
    if (!list.length) return { saved: 0, need_pdf: [], skipped: (body.bids || []).length };
    const ids = list.map((t) => t.bid_id);
    const existing = await db(`tenders?select=bid_id,pdf_key&bid_id=in.(${ids.join(',')})`);
    const had = new Map(existing.map((r) => [r.bid_id, r]));
    // New rows get saved_by; known rows only get their listing fields refreshed (closing date can move).
    const fresh = list.filter((t) => !had.has(t.bid_id)).map((t) => ({ ...t, saved_by: who }));
    // Known rows keep their group (the AI may have corrected it), so only listing fields are refreshed.
    const old = list.filter((t) => had.has(t.bid_id)).map(({ category, ...t }) => t);
    if (fresh.length) await db('tenders?on_conflict=bid_id', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: fresh });
    if (old.length) await db('tenders?on_conflict=bid_id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: old });
    const needPdf = list.filter((t) => !(had.get(t.bid_id) || {}).pdf_key).map((t) => ({ bid_id: t.bid_id, bid_number: t.bid_number }));
    return { saved: fresh.length, updated: old.length, skipped: (body.bids || []).length - list.length, need_pdf: needPdf };
  },

  async pdf_url(body) {
    const id = Number(body.bid_id);
    const [t] = await db(`tenders?select=bid_id&bid_id=eq.${id}`);
    if (!t) throw httpError(404, 'Save the bid first');
    return { url: ociObjectUrl(T.pdfKey(id), { method: 'PUT', expires: 900 }), headers: { 'Content-Type': 'application/pdf' } };
  },

  async pdf_done(body) {
    const id = Number(body.bid_id);
    const head = await fetch(ociObjectUrl(T.pdfKey(id), { method: 'HEAD', expires: 300 }), { method: 'HEAD' });
    if (!head.ok) throw httpError(400, 'PDF upload not found');
    await db(`tenders?bid_id=eq.${id}`, {
      method: 'PATCH', prefer: 'return=minimal',
      body: { pdf_key: T.pdfKey(id), pdf_pages: Number(body.pages) || null, ai_status: 'pending', updated_at: new Date().toISOString() },
    });
    if (!T.aiConfigured()) return { ai_status: 'pending', note: 'ANTHROPIC_API_KEY not set yet' };
    return T.analyze(id);
  },

  async analyze(body) {
    return T.analyze(Number(body.bid_id));
  },

  async ping() {
    return { ok: true, ai: T.aiConfigured() };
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
