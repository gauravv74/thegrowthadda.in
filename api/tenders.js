// /api/tenders — the public GeM Tenders section.
//   GET  ?q=&cat=furniture,it&state=&city=&states=A,B&cities=X,Y&ministry=&closing=7&hv=1&sort=new|closing&page=1\n//        → open tenders (free visitors: first page only, the first few full and the rest locked)
//   GET  ?id=<bid_id>                                                   → one tender
//   GET  ?stats=1                                                       → counts + filter options\n//   GET  ?places=1                                                      → states and their districts
//   POST { action: 'me' | 'save_profile' | 'checkout', ... }           → member actions (login required)
const { env, json, handler, readJson, httpError, getUser, optionalUser, db, q, razorpay, buyerPhone, hmacHex, safeEqual } = require('./_lib');
const T = require('./_tenders');
const C = require('./_categories');
const DOCS = require('./_tender_docs');

const PAGE = 20;
const SAMPLE = 4; // free visitors see this many full tenders per search…
const LOCKED = 4; // …then this many locked ones (no title, buyer or link) and the total count
const clean = (s, n = 80) => String(s || '').replace(/[,()*"\\%]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const SELECT = 'bid_id,bid_number,title,category,quantity,ministry,department,is_high_value,start_at,end_at,state,city,states,cities,created_at';
const csv = (v, n = 40) => String(v || '').split(',').map((x) => clean(x, 60)).filter(Boolean).slice(0, n);
const inList = (vals) => 'in.(' + vals.map((v) => '"' + v + '"').join(',') + ')';
const arr = (vals) => '{' + vals.map((v) => '"' + v + '"').join(',') + '}';

// Rows matching a filter, with the total count (PostgREST returns at most 1000 rows per call).
async function rowsAndCount(path) {
  const r = await fetch(env('SUPABASE_URL') + '/rest/v1/' + path, {
    headers: { apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: 'Bearer ' + env('SUPABASE_SERVICE_ROLE_KEY'), Prefer: 'count=exact' },
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Supabase ${path} → ${r.status}: ${text}`);
  const total = Number(String(r.headers.get('content-range') || '').split('/')[1]);
  return { rows: JSON.parse(text), total: Number.isFinite(total) ? total : null };
}

async function allRows(path, max = 20000) {
  const out = [];
  for (let off = 0; off < max; off += 1000) {
    const part = await db(`${path}&limit=1000&offset=${off}`);
    out.push(...part);
    if (part.length < 1000) break;
  }
  return out;
}

// What a locked card may show: enough to see the tender exists and where, not enough to find it on GeM.
const lockedRow = (t) => ({ locked: true, category: t.category || 'other', states: t.states || [], cities: t.cities || [], state: t.state || null, city: t.city || null, end_at: t.end_at, is_high_value: t.is_high_value });

async function list(query, req, res) {
  const user = await optionalUser(req).catch(() => null);
  const pro = user ? await T.isPro(user.email) : false;
  const now = new Date().toISOString();
  const f = [`end_at=gt.${q(now)}`];
  const text = clean(query.q);
  if (text) {
    const like = `*${text.replace(/\s+/g, '*')}*`;
    f.push('or=(' + ['title', 'ministry', 'department', 'bid_number', 'state', 'city'].map((c) => `${c}.ilike.${like}`).join(',') + ')');
  }
  if (query.ministry) f.push(`ministry=eq.${q(String(query.ministry).slice(0, 200))}`);
  if (query.state) f.push('states=cs.' + q(arr([C.stateName(clean(query.state, 60))])));
  if (query.city) f.push('cities=cs.' + q(arr([clean(query.city, 60)])));
  const cats = csv(query.cat).filter((c) => C.BY_ID[c]);
  if (cats.length) f.push('category=' + q(inList(cats)));
  // A member's area: their whole states, or just some districts. Bids saved without a location are
  // kept too, the same as the daily alert emails (which send them marked "PDF mein dekhiye").
  const states = csv(query.states).map(C.stateName), cities = csv(query.cities);
  const area = [states.length ? 'states.ov.' + arr(states) : '', cities.length ? 'cities.ov.' + arr(cities) : ''].filter(Boolean);
  if (area.length) f.push('and=' + q('(or(' + area.concat('states.eq.{}').join(',') + '))'));
  const days = Number(query.closing);
  if (days > 0 && days < 90) f.push(`end_at=lt.${q(new Date(Date.now() + days * 86400e3).toISOString())}`);
  if (query.hv === '1') f.push('is_high_value=eq.true');
  const order = query.sort === 'closing' ? 'end_at.asc' : 'created_at.desc';
  const page = pro ? Math.max(1, Math.min(200, Number(query.page) || 1)) : 1;
  const limit = pro ? PAGE + 1 : SAMPLE + LOCKED;
  const { rows, total } = await rowsAndCount(`tenders?select=${SELECT}&${f.join('&')}&order=${order}&limit=${limit}&offset=${(page - 1) * PAGE}`);
  res.setHeader('Cache-Control', user ? 'private, no-store' : 'public, max-age=60');
  const items = rows.slice(0, PAGE).map((t, i) => (pro || i < SAMPLE ? T.publicRow(t) : lockedRow(t)));
  json(res, 200, { items, more: pro && rows.length > PAGE, page, total, pro, logged_in: !!user, sample: pro ? null : SAMPLE });
}

async function stats(res) {
  const now = new Date();
  const rows = await allRows(`tenders?select=ministry,states,category,created_at&end_at=gt.${q(now.toISOString())}&order=bid_id.asc`);
  const count = (k) => Object.entries(rows.reduce((m, r) => (r[k] ? ((m[r[k]] = (m[r[k]] || 0) + 1), m) : m), {}))
    .sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n }));
  const byState = rows.reduce((m, r) => { (r.states || []).forEach((x) => { m[x] = (m[x] || 0) + 1; }); return m; }, {});
  const dayAgo = now.getTime() - 86400e3;
  res.setHeader('Cache-Control', 'public, max-age=300');
  json(res, 200, {
    open: rows.length,
    today: rows.filter((r) => new Date(r.created_at).getTime() > dayAgo).length,
    ministries: count('ministry').slice(0, 40),
    // Every state, so the filter always lists them; ones with tenders first.
    states: C.STATES.map((name) => ({ name, n: byState[name] || 0 })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)),
    categories: C.publicList().map((c) => ({ ...c, n: rows.filter((r) => (r.category || 'other') === c.id).length })),
    plans: Object.values(T.plans()),
  });
}

async function detail(id, req, res) {
  if (!(Number(id) > 0)) throw httpError(400, 'Bad tender id');
  const user = await optionalUser(req).catch(() => null);
  const [[t], pro] = await Promise.all([
    db(`tenders?select=*&bid_id=eq.${Number(id)}`),
    user ? T.isPro(user.email) : false,
  ]);
  if (!t) throw httpError(404, 'Tender not found');
  json(res, 200, { tender: T.publicRow(t, { pro, detail: true }), pro, logged_in: !!user });
}


// ─── Pay-per-tender (₹9) for people coming from Instagram comments: /t/<bid_id> ───
// Before paying they see only what makes them want it (item, quantity, buyer ministry, closing date).
// After paying: everything, with the bid number and the GeM PDF link. The browser keeps a signed
// key per tender, so a reload or a second visit on that phone does not ask again.
const unlockPaise = () => Number(env('TENDER_UNLOCK_PAISE', 900)) || 900;
const unlockKey = (bid, orderId) => hmacHex(env('RAZORPAY_KEY_SECRET', '') + '|tender-unlock', bid + '|' + orderId);
const teaserRow = (t) => ({ bid_id: t.bid_id, title: t.title, category: t.category || 'other', quantity: t.quantity, ministry: t.ministry, end_at: t.end_at, start_at: t.start_at, is_high_value: t.is_high_value, states: t.states || [], state: t.state || null });

// After payment: the tender plus our own copy of the bid PDF when we have one (see _tender_docs.js).
function paidRow(t) {
  const d = DOCS[t.bid_id], base = d && `/assets/bids/${d.dir}/`;
  return { ...T.publicRow(t), doc: d ? { pdf: `${base}GeM-${t.bid_id}.pdf`, pages: Array.from({ length: d.pages }, (_, i) => `${base}${i + 1}.jpg`) } : null };
}

async function tenderById(id) {
  if (!(Number(id) > 0)) throw httpError(400, 'Bad tender id');
  const [t] = await db(`tenders?select=*&bid_id=eq.${Number(id)}`);
  if (!t) throw httpError(404, 'Tender not found');
  return t;
}

const unlock = {
  async teaser(body) {
    const t = await tenderById(body.id);
    return { tender: teaserRow(t), price_paise: unlockPaise() };
  },
  async order(body) {
    const t = await tenderById(body.id);
    const amount = unlockPaise();
    const order = await razorpay('orders', { method: 'POST', body: { amount, currency: 'INR', receipt: ('tgau_' + Date.now()).slice(0, 40), notes: { tender_unlock: String(t.bid_id), bid_number: t.bid_number || '' } } });
    await db('orders', { method: 'POST', prefer: 'return=minimal', body: { id: order.id, email: null, course_id: null, amount_paise: amount, status: 'created', raw: { tender_unlock: t.bid_id, source: String(body.src || '').slice(0, 40) || null, vid: require('./_analytics').visitorId(body.vid) } } });
    return { order_id: order.id, amount, currency: 'INR', key_id: env('RAZORPAY_KEY_ID'), title: 'GeM Tender: ' + String(t.title || '').slice(0, 60) };
  },
  async verify(body) {
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sig } = body;
    if (!orderId || !paymentId || !sig) throw httpError(400, 'Payment details missing');
    if (!env('RAZORPAY_KEY_SECRET') || !safeEqual(hmacHex(env('RAZORPAY_KEY_SECRET'), orderId + '|' + paymentId), sig)) throw httpError(400, 'Payment could not be verified');
    const [order] = await db(`orders?select=id,raw&id=eq.${q(orderId)}`);
    if (!order || !order.raw || !order.raw.tender_unlock) throw httpError(404, 'Order not found');
    const p = await razorpay('payments/' + encodeURIComponent(paymentId)).catch(() => ({}));
    await db(`orders?id=eq.${q(orderId)}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'paid', payment_id: paymentId, email: (p.email || '').toLowerCase() || null, raw: { ...order.raw, contact: buyerPhone(p.contact) }, updated_at: new Date().toISOString() } });
    const t = await tenderById(order.raw.tender_unlock);
    return { key: unlockKey(t.bid_id, orderId), order_id: orderId, tender: paidRow(t) };
  },
  async view(body) {
    const t = await tenderById(body.id);
    if (!body.order_id || !safeEqual(unlockKey(t.bid_id, String(body.order_id)), body.key)) throw httpError(403, 'Locked');
    return { tender: paidRow(t) };
  },
  // Optional WhatsApp number typed after paying. Only the browser holding this tender's key can set it.
  async contact(body) {
    const orderId = String(body.order_id || ''), phone = buyerPhone(body.phone);
    if (!orderId || !safeEqual(unlockKey(Number(body.id), orderId), body.key)) throw httpError(403, 'Locked');
    if (!phone) throw httpError(400, 'Sahi 10 digit number daaliye');
    const [order] = await db(`orders?select=id,raw&id=eq.${q(orderId)}`);
    if (!order) throw httpError(404, 'Order not found');
    await db(`orders?id=eq.${q(orderId)}`, { method: 'PATCH', prefer: 'return=minimal', body: { raw: { ...order.raw, contact: phone }, updated_at: new Date().toISOString() } });
    return { ok: true };
  },
  // Paid in the UPI app but the page was reloaded or closed before 'verify' ran: the phone still knows
  // its order id, so ask Razorpay's answer (webhook → orders, or the order itself) and open the tender.
  async restore(body) {
    const orderId = String(body.order_id || '');
    if (!/^order_[A-Za-z0-9]{8,30}$/.test(orderId)) throw httpError(400, 'Bad order');
    const [order] = await db(`orders?select=id,status,raw&id=eq.${q(orderId)}`);
    if (!order || !order.raw || String(order.raw.tender_unlock) !== String(body.id)) throw httpError(404, 'Order not found');
    if (order.status !== 'paid') {
      const o = await razorpay('orders/' + encodeURIComponent(orderId));
      if (o.status !== 'paid') return { paid: false };
    }
    const t = await tenderById(body.id);
    return { paid: true, key: unlockKey(t.bid_id, orderId), order_id: orderId, tender: paidRow(t) };
  },
};

const actions = {
  async me(user) {
    const [sub, [profile]] = await Promise.all([
      T.subscription(user.email),
      db(`tender_profiles?select=company,alert_keywords,alert_categories,alert_states,alert_cities,alerts_on&email=eq.${q(user.email)}`),
    ]);
    return { email: user.email, pro: await T.isPro(user.email), sub, profile: profile || null, plans: Object.values(T.plans()), categories: C.publicList() };
  },

  async save_profile(user, body) {
    const c = body.company || {};
    const num = (v, max) => { const n = Number(v); return v === '' || v == null || !(n >= 0) ? null : Math.min(n, max); };
    const company = {
      name: String(c.name || '').slice(0, 120),
      turnover_lakh: num(c.turnover_lakh, 1e6),
      years: num(c.years, 100),
      mse: !!c.mse, startup: !!c.startup, oem: !!c.oem,
      states: (Array.isArray(c.states) ? c.states : []).map((s) => String(s).slice(0, 40)).slice(0, 40),
    };
    const list = (v, n, len) => (Array.isArray(v) ? v : String(v || '').split(',')).map((k) => String(k).trim().slice(0, len)).filter(Boolean).slice(0, n);
    const keywords = list(body.alert_keywords, 30, 40).map((k) => k.toLowerCase());
    const categories = list(body.alert_categories, 20, 30).filter((c) => C.BY_ID[c]);
    const states = [...new Set(list(body.alert_states, 40, 60).map(C.stateName))];
    const cities = list(body.alert_cities, 30, 40);
    await db('tender_profiles?on_conflict=email', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: { email: user.email, company, alert_keywords: keywords, alert_categories: categories, alert_states: states, alert_cities: cities, alerts_on: body.alerts_on !== false, updated_at: new Date().toISOString() },
    });
    return { ok: true };
  },

  // Razorpay order for a plan. Paid → /api/verify-payment (or the webhook) calls T.activatePlan.
  async checkout(user, body) {
    const plan = T.plans()[body.plan];
    if (!plan) throw httpError(400, 'Plan chuniye: monthly ya yearly');
    const amount = plan.rupees * 100;
    const order = await razorpay('orders', {
      method: 'POST',
      body: { amount, currency: 'INR', receipt: ('tgat_' + Date.now()).slice(0, 40), notes: { tender_plan: plan.id, email: user.email } },
    });
    await db('orders', {
      method: 'POST', prefer: 'return=minimal',
      body: { id: order.id, email: user.email, course_id: null, amount_paise: amount, status: 'created', raw: { tender_plan: plan.id } },
    });
    return { order_id: order.id, amount, currency: 'INR', key_id: env('RAZORPAY_KEY_ID'), email: user.email, title: `GeM Tenders · ${plan.label}` };
  },
};

module.exports = handler(['GET', 'POST'], async (req, res) => {
  if (req.method === 'GET') {
    const query = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    if (query.id) return detail(query.id, req, res);
    if (query.stats) return stats(res);
    if (query.places) { res.setHeader('Cache-Control', 'public, max-age=86400'); return json(res, 200, { states: C.STATES, districts: C.DISTRICTS }); }
    return list(query, req, res);
  }
  const body = await readJson(req);
  if (String(body.action || '').startsWith('unlock_')) {
    const u = unlock[body.action.slice(7)];
    if (!u) throw httpError(400, 'Unknown action');
    res.setHeader('Cache-Control', 'no-store');
    return json(res, 200, await u(body));
  }
  const fn = actions[body.action];
  if (!fn) throw httpError(400, 'Unknown action');
  const user = await getUser(req);
  json(res, 200, await fn(user, body));
});
