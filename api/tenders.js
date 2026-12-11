// /api/tenders — the public GeM Tenders section.
//   GET  ?q=&cat=furniture,it&state=&states=A,B&ministry=&closing=7&hv=1&sort=new|closing&page=1 → open tenders
//   GET  ?id=<bid_id>                                                   → one tender
//   GET  ?stats=1                                                       → counts + filter options
//   POST { action: 'me' | 'save_profile' | 'checkout', ... }           → member actions (login required)
const { env, json, handler, readJson, httpError, getUser, optionalUser, db, q, razorpay } = require('./_lib');
const T = require('./_tenders');
const C = require('./_categories');

const PAGE = 20;
const clean = (s, n = 80) => String(s || '').replace(/[,()*"\\%]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const SELECT = 'bid_id,bid_number,title,category,quantity,ministry,department,is_high_value,start_at,end_at,state,city,states,cities,created_at';
const csv = (v, n = 40) => String(v || '').split(',').map((x) => clean(x, 60)).filter(Boolean).slice(0, n);
const inList = (vals) => 'in.(' + vals.map((v) => '"' + v + '"').join(',') + ')';
const arr = (vals) => '{' + vals.map((v) => '"' + v + '"').join(',') + '}';

async function list(query, res) {
  const now = new Date().toISOString();
  const f = [`end_at=gt.${q(now)}`];
  const text = clean(query.q);
  if (text) {
    const like = `*${text.replace(/\s+/g, '*')}*`;
    f.push('or=(' + ['title', 'ministry', 'department', 'bid_number', 'state', 'city'].map((c) => `${c}.ilike.${like}`).join(',') + ')');
  }
  if (query.ministry) f.push(`ministry=eq.${q(String(query.ministry).slice(0, 200))}`);
  if (query.state) f.push('states=cs.' + q(arr([C.stateName(clean(query.state, 60))])));
  const cats = csv(query.cat).filter((c) => C.BY_ID[c]);
  if (cats.length) f.push('category=' + q(inList(cats)));
  const states = csv(query.states);
  if (states.length) f.push('and=(or(states.ov.' + q(arr(states.map(C.stateName))) + ',states.eq.{}))');
  const days = Number(query.closing);
  if (days > 0 && days < 90) f.push(`end_at=lt.${q(new Date(Date.now() + days * 86400e3).toISOString())}`);
  if (query.hv === '1') f.push('is_high_value=eq.true');
  const order = query.sort === 'closing' ? 'end_at.asc' : 'created_at.desc';
  const page = Math.max(1, Math.min(200, Number(query.page) || 1));
  const rows = await db(`tenders?select=${SELECT}&${f.join('&')}&order=${order}&limit=${PAGE + 1}&offset=${(page - 1) * PAGE}`);
  res.setHeader('Cache-Control', 'public, max-age=60');
  json(res, 200, { items: rows.slice(0, PAGE).map((t) => T.publicRow(t)), more: rows.length > PAGE, page });
}

async function stats(res) {
  const now = new Date();
  const rows = await db(`tenders?select=ministry,states,category,created_at&end_at=gt.${q(now.toISOString())}&limit=20000`);
  const count = (k) => Object.entries(rows.reduce((m, r) => (r[k] ? ((m[r[k]] = (m[r[k]] || 0) + 1), m) : m), {}))
    .sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n }));
  const dayAgo = now.getTime() - 86400e3;
  res.setHeader('Cache-Control', 'public, max-age=300');
  json(res, 200, {
    open: rows.length,
    today: rows.filter((r) => new Date(r.created_at).getTime() > dayAgo).length,
    ministries: count('ministry').slice(0, 40),
    states: Object.entries(rows.reduce((m, r) => { (r.states || []).forEach((x) => { m[x] = (m[x] || 0) + 1; }); return m; }, {})).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })),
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
    return list(query, res);
  }
  const body = await readJson(req);
  const fn = actions[body.action];
  if (!fn) throw httpError(400, 'Unknown action');
  const user = await getUser(req);
  json(res, 200, await fn(user, body));
});
