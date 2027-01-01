// POST /api/admin { action, ... } — only for emails listed in ADMIN_EMAILS.
const { env, json, handler, readJson, httpError, getUser, db, q, isAdmin, grant, ociObjectUrl } = require('./_lib');
const coupons = require('./_coupons');

const SLUG = /^[a-z0-9][a-z0-9-]{1,48}$/;
const PART_SIZE = (Number(process.env.UPLOAD_PART_MB) || 10) * 1024 * 1024; // 10 MB (S3 minimum is 5 MB except the last part)
// Upload keys always look like "<course-id>/<stamp>-<name>.<ext>" — nothing else can be written.
// Delete an uploaded video from the Oracle bucket once no lesson points to it any more.
// Links (YouTube / https) are never touched. Failures are logged, never shown as errors.
async function deleteVideoIfUnused(key) {
  key = String(key || '').trim();
  if (!key || /^https?:\/\//i.test(key) || key.includes('..') || !key.includes('/')) return false;
  try {
    const still = await db(`lessons?select=id&video_key=eq.${q(key)}&limit=1`);
    if (still.length) return false;
    const r = await fetch(ociObjectUrl(key, { method: 'DELETE' }), { method: 'DELETE' });
    if (!r.ok && r.status !== 404) { console.error('[video] delete failed', key, r.status); return false; }
    console.log('[video] deleted', key);
    return true;
  } catch (e) {
    console.error('[video] delete error', key, e.message);
    return false;
  }
}

function checkKey(key) {
  if (!/^[a-z0-9][a-z0-9-]{1,48}\/[a-z0-9-]{1,80}\.(mp4|mov|m4v|webm|mkv)$/.test(String(key || ''))) throw httpError(400, 'Bad upload key');
}

const actions = {
  async list() {
    const [courses, lessons, enrollments, unmatched, filings] = await Promise.all([
      db('courses?select=*&order=sort.asc,created_at.asc'),
      db('lessons?select=*&order=course_id.asc,position.asc'),
      db('enrollments?select=*&order=created_at.desc&limit=500'),
      db('orders?select=*&status=eq.unmatched&order=created_at.desc&limit=100'),
      db('orders?select=id,email,amount_paise,payment_id,created_at,service:raw->>service,contact:raw->>contact,tender:raw->>filing_tender&status=eq.paid&raw->>service=not.is.null&order=created_at.desc&limit=200'),
    ]);
    return { courses, lessons, enrollments, unmatched, filings };
  },

  async save_course({ course }) {
    const c = course || {};
    if (!SLUG.test(c.id || '')) throw httpError(400, 'Course ID: lowercase letters, numbers and - only (e.g. gem-recorded)');
    if (!c.title) throw httpError(400, 'Title is required');
    const rupees = Number(c.price_rupees);
    if (!(rupees >= 1)) throw httpError(400, 'Price must be ₹1 or more');
    await db('courses?on_conflict=id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: {
        id: c.id, title: String(c.title).trim(), description: String(c.description || ''),
        price_paise: Math.round(rupees * 100), thumbnail: c.thumbnail || null,
        published: !!c.published, sort: Number(c.sort) || 0,
      },
    });
    return { ok: true };
  },

  async save_lesson({ lesson }) {
    const l = lesson || {};
    if (!l.course_id || !l.title) throw httpError(400, 'Course and title are required');
    const body = {
      course_id: l.course_id, title: String(l.title).trim(), position: Number(l.position) || 0,
      video_key: String(l.video_key || '').trim().replace(/^\/+/, ''), duration: l.duration || null,
    };
    let oldKey = null;
    if (l.id) {
      const [prev] = await db(`lessons?select=video_key&id=eq.${q(l.id)}`);
      oldKey = prev && prev.video_key;
      await db(`lessons?id=eq.${q(l.id)}`, { method: 'PATCH', prefer: 'return=minimal', body });
    } else await db('lessons', { method: 'POST', prefer: 'return=minimal', body });
    // Video replaced → remove the old file from storage (if no other lesson still uses it).
    const deleted_file = oldKey && oldKey !== body.video_key ? await deleteVideoIfUnused(oldKey) : false;
    return { ok: true, deleted_file };
  },

  async delete_lesson({ id }) {
    const [prev] = await db(`lessons?select=video_key&id=eq.${q(id)}`);
    await db(`lessons?id=eq.${q(id)}`, { method: 'DELETE', prefer: 'return=minimal' });
    const deleted_file = prev ? await deleteVideoIfUnused(prev.video_key) : false;
    return { ok: true, deleted_file };
  },

  async grant({ email, course_id }, admin) {
    await grant({ email, course_id, source: 'manual', granted_by: admin });
    return { ok: true };
  },

  async revoke({ email, course_id }) {
    await db(`enrollments?email=eq.${q(String(email).toLowerCase())}&course_id=eq.${q(course_id)}`, {
      method: 'DELETE', prefer: 'return=minimal',
    });
    return { ok: true };
  },

  // Match an "unmatched" Razorpay payment (e.g. old Payment Button) to a course.
  async resolve_payment({ id, email, course_id }, admin) {
    const [o] = await db(`orders?select=*&id=eq.${q(id)}`);
    if (!o) throw httpError(404, 'Payment not found');
    await grant({ email: email || o.email, course_id, source: 'razorpay', payment_id: o.payment_id, amount_paise: o.amount_paise, granted_by: admin, phone: o.raw && o.raw.contact });
    await db(`orders?id=eq.${q(id)}`, {
      method: 'PATCH', prefer: 'return=minimal',
      body: { status: 'paid', course_id, email: (email || o.email || '').toLowerCase(), updated_at: new Date().toISOString() },
    });
    return { ok: true };
  },

  // ── Video upload: browser sends 10 MB parts straight to the private Oracle bucket ──
  async upload_start({ course_id, filename, content_type }) {
    if (!SLUG.test(course_id || '')) throw httpError(400, 'Pick a course first');
    const base = String(filename || 'video').toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'video';
    const ext = (String(filename || '').toLowerCase().match(/\.(mp4|mov|m4v|webm|mkv)$/) || [, 'mp4'])[1];
    const key = `${course_id}/${Date.now().toString(36)}-${base}.${ext}`;
    const type = /^video\/[\w.+-]+$/.test(content_type || '') ? content_type : 'video/mp4';
    const r = await fetch(ociObjectUrl(key, { method: 'POST', query: { uploads: '' } }), { method: 'POST', headers: { 'Content-Type': type } });
    const x = await r.text();
    const upload_id = (x.match(/<UploadId>([^<]+)</) || [])[1];
    if (!r.ok || !upload_id) { console.error('[upload] start failed', r.status, x.slice(0, 300)); throw Object.assign(httpError(502, 'Could not start the upload. Please try again.'), { expose: true }); }
    return { key, upload_id, part_size: PART_SIZE };
  },

  async upload_urls({ key, upload_id, parts }) {
    checkKey(key);
    const nums = (Array.isArray(parts) ? parts : []).map(Number).filter((n) => n >= 1 && n <= 10000).slice(0, 200);
    const urls = {};
    for (const n of nums) urls[n] = ociObjectUrl(key, { method: 'PUT', query: { partNumber: String(n), uploadId: String(upload_id) }, expires: 6 * 3600 });
    return { urls };
  },

  async upload_complete({ key, upload_id }) {
    checkKey(key);
    const parts = [];
    let marker = '';
    for (let page = 0; page < 20; page++) {
      const query = { uploadId: String(upload_id) };
      if (marker) query['part-number-marker'] = marker;
      const r = await fetch(ociObjectUrl(key, { query }));
      const x = await r.text();
      if (!r.ok) { console.error('[upload] list failed', r.status, x.slice(0, 300)); throw Object.assign(httpError(502, 'Could not finish the upload. Please try again.'), { expose: true }); }
      for (const m of x.matchAll(/<Part>[\s\S]*?<PartNumber>(\d+)<\/PartNumber>[\s\S]*?<ETag>([^<]+)<\/ETag>[\s\S]*?<\/Part>/g)) parts.push([Number(m[1]), m[2]]);
      if (!/<IsTruncated>true<\/IsTruncated>/.test(x)) break;
      marker = (x.match(/<NextPartNumberMarker>(\d+)</) || [])[1] || '';
      if (!marker) break;
    }
    if (!parts.length) throw Object.assign(httpError(400, 'No video data was uploaded.'), { expose: true });
    parts.sort((a, b) => a[0] - b[0]);
    const xml = '<CompleteMultipartUpload>' + parts.map(([n, e]) => `<Part><PartNumber>${n}</PartNumber><ETag>${e}</ETag></Part>`).join('') + '</CompleteMultipartUpload>';
    const r = await fetch(ociObjectUrl(key, { method: 'POST', query: { uploadId: String(upload_id) } }), { method: 'POST', body: xml, headers: { 'Content-Type': 'application/xml' } });
    const x = await r.text();
    if (!r.ok || /<Error>/.test(x)) { console.error('[upload] complete failed', r.status, x.slice(0, 300)); throw Object.assign(httpError(502, 'Could not finish the upload. Please try again.'), { expose: true }); }
    return { ok: true, key, parts: parts.length };
  },

  async upload_abort({ key, upload_id }) {
    checkKey(key);
    await fetch(ociObjectUrl(key, { method: 'DELETE', query: { uploadId: String(upload_id) } }), { method: 'DELETE' }).catch(() => {});
    return { ok: true };
  },

  async list_coupons() {
    const [list, used] = await Promise.all([coupons.loadCoupons(true), coupons.usage()]);
    return { coupons: list.map((c) => ({ ...c, used: used[c.code] || 0 })) };
  },

  // Create or update one coupon. `original` = its old code when the code itself was renamed.
  async save_coupon({ coupon, original }) {
    const c = coupons.normalize(coupon || {});
    const list = await coupons.loadCoupons(true);
    const old = String(original || '').toUpperCase();
    if (list.some((x) => x.code === c.code && x.code !== old)) throw Object.assign(httpError(400, 'This code already exists'), { expose: true });
    const i = list.findIndex((x) => x.code === (old || c.code));
    const next = list.slice();
    if (i >= 0) next[i] = c; else next.push(c);
    await coupons.saveCoupons(next);
    return { ok: true };
  },

  async delete_coupon({ code }) {
    const list = await coupons.loadCoupons(true);
    await coupons.saveCoupons(list.filter((x) => x.code !== String(code || '').toUpperCase()));
    return { ok: true };
  },

  // ─── GeM Tenders ───
  async tender_overview() {
    const T = require('./_tenders');
    const [recent, statuses, tokens, subs] = await Promise.all([
      db('tenders?select=bid_id,bid_number,title,category,states,cities,end_at,created_at,saved_by&order=created_at.desc&limit=40'),
      db('tenders?select=states&limit=50000'),
      db('tender_tokens?select=id,label,created_by,created_at,last_used_at,revoked&order=created_at.desc'),
      db('tender_subs?select=email,plan,valid_until,updated_at&order=updated_at.desc&limit=200'),
    ]);
    const placed = statuses.filter((r) => r.states && r.states.length).length;
    return { recent, placed, total: statuses.length, tokens, subs, plans: Object.values(T.plans()) };
  },

  async tender_token({ label }, admin) {
    return { token: await require('./_tenders').newToken({ label: label || 'Chrome', created_by: admin }) };
  },

  async tender_revoke({ id }) {
    await db(`tender_tokens?id=eq.${q(id)}`, { method: 'PATCH', prefer: 'return=minimal', body: { revoked: true } });
    return { ok: true };
  },

  async tender_delete({ bid_id }) {
    const id = Number(bid_id);
    const [t] = await db(`tenders?select=pdf_key&bid_id=eq.${id}`);
    if (t && t.pdf_key) await fetch(ociObjectUrl(t.pdf_key, { method: 'DELETE' }), { method: 'DELETE' }).catch(() => {});
    await db(`tenders?bid_id=eq.${id}`, { method: 'DELETE', prefer: 'return=minimal' });
    return { ok: true };
  },

  async tender_sync({ pages, byType }) {
    const url = env('SYNC_WORKER_URL', '').replace(/\/+$/, '');
    const secret = env('SYNC_WORKER_SECRET', '');
    if (!url || !secret) {
      throw httpError(503, 'Sync worker configure nahi hai. Vercel pe SYNC_WORKER_URL aur SYNC_WORKER_SECRET set kariye.');
    }
    const r = await fetch(`${url}/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret },
      body: JSON.stringify({ pages: Math.max(1, Math.min(100, Number(pages) || 30)), byType: byType || 'product' }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw httpError(502, data.error || `Sync worker HTTP ${r.status}`);
    return data;
  },

  async tender_sync_status() {
    const url = env('SYNC_WORKER_URL', '').replace(/\/+$/, '');
    const secret = env('SYNC_WORKER_SECRET', '');
    if (!url || !secret) return { configured: false };
    const r = await fetch(`${url}/status`, {
      headers: { Authorization: 'Bearer ' + secret },
      signal: AbortSignal.timeout(10000),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw httpError(502, data.error || `Sync worker HTTP ${r.status}`);
    return { configured: true, ...data };
  },

  // ─── Site analytics (js/track.js → /api/beacon → site_events) ───
  async analytics({ days }) {
    const A = require('./_analytics');
    const n = Math.max(1, Math.min(Number(days) || 7, 90));
    const since = A.istDay(Date.now() - (n - 1) * 86400000);
    const rows = [];
    try {
      for (let page = 0; page < 60; page++) {
        const part = await db(`site_events?select=ts,day,vid,sid,email,kind,page,target,src,camp,device&day=gte.${since}&order=id.asc&limit=1000&offset=${page * 1000}`);
        rows.push(...part);
        if (part.length < 1000) break;
      }
    } catch (e) {
      if (/site_events|42P01|PGRST205/.test(e.message)) return { setup: true };
      throw e;
    }
    // Keep 120 days. Rare, so it costs nothing.
    if (Math.random() < 0.05) db(`site_events?day=lt.${A.istDay(Date.now() - 120 * 86400000)}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
    const admins = String(env('ADMIN_EMAILS', '')).toLowerCase().split(/[\s,]+/).filter(Boolean);
    const students = {};
    const emails = [...new Set(rows.map((r) => r.email).filter(Boolean))];
    for (let i = 0; i < emails.length; i += 100) {
      const list = emails.slice(i, i + 100).map((e) => '"' + e.replace(/"/g, '') + '"').join(',');
      for (const e of await db(`enrollments?select=email,created_at&email=in.(${q(list)})`)) {
        const t = Date.parse(e.created_at);
        if (students[e.email] == null || t < students[e.email]) students[e.email] = t;
      }
    }
    // The payments themselves, from the orders table: this is the money that really came in.
    const orders = [];
    for (let page = 0; page < 20; page++) {
      const part = await db(`orders?select=course_id,amount_paise,created_at,tender:raw->>tender_unlock,plan:raw->>tender_plan,service:raw->>service,vid:raw->>vid&status=in.(paid,unmatched)&created_at=gte.${since}T00:00:00%2B05:30&order=created_at.asc&limit=1000&offset=${page * 1000}`);
      orders.push(...part.filter((o) => o.course_id || o.tender || o.plan || o.service));
      if (part.length < 1000) break;
    }
    return A.summary(rows, { days: n, since, admins, students, orders });
  },

  async dismiss_payment({ id }) {
    await db(`orders?id=eq.${q(id)}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'dismissed' } });
    return { ok: true };
  },
};

module.exports = handler(['POST'], async (req, res) => {
  const user = await getUser(req);
  if (!isAdmin(user.email)) throw httpError(403, 'You do not have admin access');
  const body = await readJson(req);
  const fn = actions[body.action];
  if (!fn) throw httpError(400, 'Unknown action');
  json(res, 200, await fn(body, user.email));
});
