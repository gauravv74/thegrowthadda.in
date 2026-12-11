// Shared code for the GeM Tenders section: plans, access rules, the AI reader and alert emails.
const crypto = require('crypto');
const { env, db, q, httpError, isAdmin, ociObjectUrl } = require('./_lib');
const C = require('./_categories');

// ─── Plans (prices in rupees; change with TENDER_PRICE_MONTHLY / TENDER_PRICE_YEARLY on Vercel) ───
function plans() {
  return {
    monthly: { id: 'monthly', label: 'Monthly', days: 31, rupees: Number(env('TENDER_PRICE_MONTHLY', 499)) || 499 },
    yearly: { id: 'yearly', label: 'Yearly', days: 366, rupees: Number(env('TENDER_PRICE_YEARLY', 3999)) || 3999 },
  };
}

async function subscription(email) {
  if (!email) return null;
  const [s] = await db(`tender_subs?select=plan,valid_until&email=eq.${q(email)}`);
  return s || null;
}

async function isPro(email) {
  if (!email) return false;
  if (isAdmin(email)) return true;
  const s = await subscription(email);
  return !!(s && new Date(s.valid_until) > new Date());
}

// Called after a verified payment (verify-payment or the webhook). Safe to call twice for one payment.
async function activatePlan({ email, plan, payment_id, amount_paise }) {
  const p = plans()[plan];
  if (!p) throw new Error('Unknown tender plan ' + plan);
  email = String(email).toLowerCase();
  const [cur] = await db(`tender_subs?select=*&email=eq.${q(email)}`);
  const seen = cur && Array.isArray(cur.payments) ? cur.payments : [];
  if (seen.some((x) => x.id === payment_id)) return { already: true, valid_until: cur.valid_until };
  const base = cur && new Date(cur.valid_until) > new Date() ? new Date(cur.valid_until) : new Date();
  const until = new Date(base.getTime() + p.days * 86400e3).toISOString();
  await db('tender_subs?on_conflict=email', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: {
      email, plan, valid_until: until, last_payment_id: payment_id,
      payments: seen.concat([{ id: payment_id, plan, amount_paise, at: new Date().toISOString() }]).slice(-50),
      updated_at: new Date().toISOString(),
    },
  });
  await sendPlanEmail(email, p, until).catch((e) => console.error('[tenders] plan email failed', e.message));
  return { valid_until: until };
}

// ─── What each visitor may see ───
const FREE_AI = ['plain_title', 'summary', 'hinglish', 'state', 'city', 'estimated_value_inr', 'emd_inr', 'delivery_days', 'bid_end', 'bid_open'];

function publicRow(t, { pro = false, detail = false } = {}) {
  const ai = t.ai || null;
  const out = {
    bid_id: t.bid_id, bid_number: t.bid_number, title: t.title, quantity: t.quantity,
    ministry: t.ministry, department: t.department, is_high_value: t.is_high_value,
    start_at: t.start_at, end_at: t.end_at, state: t.state, value_inr: t.value_inr, emd_inr: t.emd_inr,
    ai_status: t.ai_status, created_at: t.created_at, category: t.category || 'other',
    gem_url: 'https://bidplus.gem.gov.in/showbidDocument/' + t.bid_id,
  };
  if (ai) {
    out.ai = {};
    for (const k of FREE_AI) out.ai[k] = ai[k] == null ? null : ai[k];
    if (detail) {
      out.counts = { eligibility: (ai.eligibility || []).length, documents: (ai.documents || []).length, watch_out: (ai.watch_out || []).length };
      if (pro) Object.assign(out.ai, ai);
    }
  }
  out.locked = detail && !!ai && !pro;
  return out;
}

// ─── Extension tokens ───
const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

async function newToken({ label, created_by }) {
  const token = 'tga_' + crypto.randomBytes(24).toString('hex');
  await db('tender_tokens', { method: 'POST', prefer: 'return=minimal', body: { token_hash: hashToken(token), label: String(label || '').slice(0, 60), created_by } });
  return token;
}

async function checkToken(req) {
  const t = String(req.headers['x-tga-token'] || '').trim();
  if (!/^tga_[a-f0-9]{48}$/.test(t)) throw httpError(401, 'Extension token missing or wrong. Admin panel → Tenders se naya token lo.');
  const [row] = await db(`tender_tokens?select=id,label,revoked&token_hash=eq.${hashToken(t)}`);
  if (!row || row.revoked) throw httpError(401, 'Ye token band ho chuka hai. Admin panel se naya token lo.');
  db(`tender_tokens?id=eq.${row.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { last_used_at: new Date().toISOString() } }).catch(() => {});
  return row;
}

// ─── GeM listing row → our columns ───
const first = (v) => (Array.isArray(v) ? v[0] : v);

function fromGem(doc) {
  const bidNumber = String(first(doc.b_bid_number) || '').trim();
  const bidId = Number(first(doc.b_id) || doc.id);
  if (!/^GEM\/\d{4}\/B\/\d+$/.test(bidNumber) || !(bidId > 0)) return null; // only normal bids, not reverse auctions
  const date = (v) => { const d = first(v); return d && !isNaN(new Date(d)) ? new Date(d).toISOString() : null; };
  return {
    bid_id: bidId,
    bid_number: bidNumber,
    title: String(first(doc.bd_category_name) || first(doc.b_category_name) || '').slice(0, 2000),
    category: C.categorize(first(doc.bd_category_name) || first(doc.b_category_name)),
    quantity: Number(first(doc.b_total_quantity)) || null,
    ministry: first(doc.ba_official_details_minName) || null,
    department: first(doc.ba_official_details_deptName) || null,
    bid_type: Number(first(doc.b_bid_type)) || null,
    is_high_value: !!first(doc.is_high_value),
    start_at: date(doc.final_start_date_sort),
    end_at: date(doc.final_end_date_sort),
    raw: doc,
    updated_at: new Date().toISOString(),
  };
}

const pdfKey = (bidId) => `tenders/${Number(bidId)}.pdf`;

// ─── AI reader ───
const nul = (type) => ({ anyOf: [{ type }, { type: 'null' }] });
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['plain_title', 'category', 'summary', 'hinglish', 'state', 'city', 'estimated_value_inr', 'emd_inr', 'epbg_percent', 'delivery_days',
    'bid_end', 'bid_open', 'pre_bid', 'evaluation', 'eligibility', 'min_turnover_lakh', 'min_experience_years', 'past_performance_percent',
    'mse_exemption', 'startup_exemption', 'documents', 'watch_out'],
  properties: {
    plain_title: { type: 'string' },
    category: { type: 'string', enum: C.IDS },
    summary: { type: 'string' },
    hinglish: { type: 'string' },
    state: nul('string'),
    city: nul('string'),
    estimated_value_inr: nul('number'),
    emd_inr: nul('number'),
    epbg_percent: nul('number'),
    delivery_days: nul('integer'),
    bid_end: nul('string'),
    bid_open: nul('string'),
    pre_bid: nul('string'),
    evaluation: nul('string'),
    eligibility: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['rule', 'detail', 'page'], properties: { rule: { type: 'string' }, detail: { type: 'string' }, page: nul('integer') } },
    },
    min_turnover_lakh: nul('number'),
    min_experience_years: nul('number'),
    past_performance_percent: nul('number'),
    mse_exemption: nul('boolean'),
    startup_exemption: nul('boolean'),
    documents: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['name', 'page'], properties: { name: { type: 'string' }, page: nul('integer') } },
    },
    watch_out: { type: 'array', items: { type: 'string' } },
  },
};

const PROMPT = `You are reading an Indian GeM (Government e-Marketplace) bid document for small sellers who will decide whether to bid.
Read every page. Fill the JSON fields:
- plain_title: what is being bought, in at most 9 plain English words with the quantity (e.g. "4,500 bed mattresses for UP schools").
- category: the one group that best fits what is being bought: ${C.CATEGORIES.map((c) => c.id + ' (' + c.label + ')').join(', ')}.
- summary: 2-3 short sentences: what, how many, where it goes, how long to deliver, and who can bid.
- hinglish: the same idea in one simple Hinglish line written in Latin script (e.g. "UP ke schools ko 4,500 gadde chahiye, 60 din mein delivery").
- state / city: consignee (delivery) location. If several, the main one.
- estimated_value_inr, emd_inr (0 if EMD is exempted or not required), epbg_percent, delivery_days.
- bid_end, bid_open, pre_bid: as written in the document (date and time), null if absent.
- evaluation: how the winner is chosen (e.g. "Total value L1", "Item-wise L1"), with the "MII purchase preference" or "reverse auction" note if any.
- eligibility: every condition a seller must meet (turnover, experience/past performance, OEM authorisation, certificates, MSE/startup exemptions), each with the page it is on.
- min_turnover_lakh: the minimum average annual turnover asked from the bidder, in lakh rupees (e.g. 25 for ₹25 lakh). null if none.
- min_experience_years: years of past experience asked. null if none.
- past_performance_percent: past performance % of bid quantity asked. null if none.
- mse_exemption / startup_exemption: true if MSEs / startups are exempted from experience and turnover, false if not, null if not said.
- documents: every document the seller must upload, with its page.
- watch_out: up to 5 unusual or risky clauses a small seller should notice (short sentences). Empty if none.
Use only what the document says. Never guess a number: use null when it is not given or not readable. Pages are 1-indexed.`;

function aiConfigured() {
  return !!(env('ANTHROPIC_API_KEY') || env('ANTHROPIC_AUTH_TOKEN'));
}

// Read one saved bid PDF with Claude and store the result on the tender row.
async function analyze(bidId) {
  const [t] = await db(`tenders?select=bid_id,pdf_key,category&bid_id=eq.${Number(bidId)}`);
  if (!t) throw httpError(404, 'Tender not found');
  if (!t.pdf_key) {
    await db(`tenders?bid_id=eq.${t.bid_id}`, { method: 'PATCH', prefer: 'return=minimal', body: { ai_status: 'nopdf' } });
    return { ai_status: 'nopdf' };
  }
  if (!aiConfigured()) throw Object.assign(httpError(503, 'AI is not set up yet (ANTHROPIC_API_KEY missing).'), { expose: true });

  const r = await fetch(ociObjectUrl(t.pdf_key, { expires: 600 }));
  if (!r.ok) throw new Error('Could not read the saved PDF: ' + r.status);
  const pdf = Buffer.from(await r.arrayBuffer());
  if (pdf.length > 24 * 1024 * 1024) return markFailed(t.bid_id, 'PDF is larger than 24 MB');
  if (pdf.slice(0, 5).toString() !== '%PDF-') return markFailed(t.bid_id, 'Saved file is not a PDF');

  const Anthropic = require('@anthropic-ai/sdk');
  const client = new Anthropic();
  let res;
  try {
    const model = env('TENDER_AI_MODEL', 'claude-opus-5-5');
    // Server-side refusal fallbacks exist for Opus/Sonnet/Fable only; Haiku has none.
    const fb = /haiku/.test(model) ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
    res = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      ...fb,
      output_config: { effort: env('TENDER_AI_EFFORT', 'low'), format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf.toString('base64') } },
          { type: 'text', text: PROMPT },
        ],
      }],
    });
  } catch (e) {
    console.error('[tenders] Claude error', e.status, e.message);
    return markFailed(t.bid_id, 'AI error ' + (e.status || '') + ': ' + String(e.message).slice(0, 300));
  }
  if (res.stop_reason === 'refusal') return markFailed(t.bid_id, 'AI declined to read this document');
  if (res.stop_reason === 'max_tokens') return markFailed(t.bid_id, 'AI answer was cut off');
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let ai;
  try { ai = JSON.parse(text); } catch { return markFailed(t.bid_id, 'AI answer was not valid JSON'); }
  ai.model = res.model;
  ai.read_at = new Date().toISOString();
  await db(`tenders?bid_id=eq.${t.bid_id}`, {
    method: 'PATCH', prefer: 'return=minimal',
    body: {
      ai, ai_status: 'done', ai_error: null,
      state: ai.state ? C.stateName(ai.state) : null, value_inr: ai.estimated_value_inr, emd_inr: ai.emd_inr,
      // The AI has read the whole PDF, so its group wins over the guess from the GeM category name.
      category: C.BY_ID[ai.category] && ai.category !== 'other' ? ai.category : t.category || 'other',
      updated_at: new Date().toISOString(),
    },
  });
  console.log('[tenders] read', t.bid_id, res.usage && JSON.stringify(res.usage));
  return { ai_status: 'done' };
}

async function markFailed(bidId, why) {
  await db(`tenders?bid_id=eq.${Number(bidId)}`, { method: 'PATCH', prefer: 'return=minimal', body: { ai_status: 'failed', ai_error: why, updated_at: new Date().toISOString() } });
  return { ai_status: 'failed', ai_error: why };
}

// ─── Emails ───
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const site = () => env('SITE_URL', 'https://thegrowthadda.peerpays.in').replace(/\/+$/, '');
const inr = (n) => (n == null ? '' : n >= 1e7 ? '₹' + (n / 1e7).toFixed(2).replace(/\.?0+$/, '') + ' Cr' : n >= 1e5 ? '₹' + (n / 1e5).toFixed(1).replace(/\.0$/, '') + ' lakh' : '₹' + Math.round(n).toLocaleString('en-IN'));
const day = (d) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

function shell(title, inner) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#f5f6fa;font-family:Arial,Helvetica,sans-serif;color:#1d2540">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6fa;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;padding:26px">
<tr><td><p style="margin:0 0 6px;font-size:12px;color:#8a90a6;font-weight:bold;letter-spacing:.06em">THE GROWTH ADDA · GeM TENDERS</p>
<h1 style="margin:0 0 14px;font-size:21px;line-height:1.3">${esc(title)}</h1>${inner}
<p style="margin:20px 0 0;font-size:12px;color:#8a90a6;line-height:1.6">Help: WhatsApp <a href="https://wa.me/918007974088" style="color:#1d2540">+91 80079 74088</a> · Alerts band karne ke liye <a href="${site()}/tender-account.html" style="color:#1d2540">account</a> kholo.</p>
</td></tr></table></td></tr></table></body></html>`;
}

async function sendPlanEmail(email, plan, until) {
  const { sendMail, mailConfigured } = require('./_mail');
  if (!mailConfigured()) return;
  const link = `${site()}/login.html?next=${encodeURIComponent('/tender-account.html')}`;
  const html = shell('Your GeM Tenders plan is active', `<p style="margin:0 0 16px;font-size:15px;line-height:1.6"><b>${esc(plan.label)}</b> plan, valid till <b>${esc(new Date(until).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' }))}</b>.<br>Ab har tender ki eligibility, documents checklist aur fit check khul gaye hain.</p>
<p style="margin:0 0 14px"><a href="${esc(link)}" style="display:inline-block;background:#f2b63c;color:#1d2540;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:10px">Set up my company &amp; alerts →</a></p>
<p style="margin:0;font-size:14px;line-height:1.6">Login: is email (<b>${esc(email)}</b>) se, 6-digit code aayega. Password nahi chahiye.</p>`);
  const text = `Your GeM Tenders ${plan.label} plan is active till ${new Date(until).toDateString()}.\nSet up your company and alerts: ${link}\n— The Growth Adda`;
  await sendMail({ to: email, subject: 'GeM Tenders plan active ✓', text, html });
}

function alertEmail(tenders, forWhat, total) {
  const rows = tenders.map((t) => {
    const a = t.ai || {};
    const where = [a.city, a.state || t.state].filter(Boolean).join(', ') || (t.where_unknown ? 'Location: PDF mein dekhiye' : '');
    const meta = [where, inr(t.value_inr), 'closes ' + day(t.end_at)].filter(Boolean).join(' · ');
    const cat = C.BY_ID[t.category] || C.BY_ID.other;
    return `<tr><td style="padding:12px 0;border-top:1px solid #eceef4"><div style="font-size:11px;color:#8a90a6;font-weight:bold;margin-bottom:3px">${cat.emoji} ${esc(cat.label.toUpperCase())}</div><a href="${site()}/tender.html?id=${t.bid_id}" style="color:#1d2540;text-decoration:none;font-weight:bold;font-size:15px">${esc(a.plain_title || t.title)}</a>
<div style="font-size:13px;color:#5b6280;margin-top:3px">${esc(t.department || t.ministry || '')}</div><div style="font-size:13px;color:#8a90a6;margin-top:2px">${esc(meta)}</div></td></tr>`;
  }).join('');
  const n = total || tenders.length;
  const head = `${n} new GeM tender${n > 1 ? 's' : ''} for you`;
  const more = n > tenders.length ? `<p style="margin:12px 0 0;font-size:13px;color:#5b6280">+${n - tenders.length} aur, website pe dekhiye.</p>` : '';
  const html = shell(head, `${forWhat ? `<p style="margin:0 0 8px;font-size:14px;color:#5b6280">Aapke liye: <b>${esc(forWhat)}</b></p>` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>${more}
<p style="margin:18px 0 0"><a href="${site()}/tenders.html?mine=1" style="display:inline-block;background:#f2b63c;color:#1d2540;text-decoration:none;font-weight:bold;padding:11px 20px;border-radius:10px">See my tenders →</a></p>`);
  const text = (forWhat ? 'For: ' + forWhat + '\n\n' : '') + tenders.map((t) => `• ${(t.ai && t.ai.plain_title) || t.title} — ${site()}/tender.html?id=${t.bid_id}`).join('\n') + '\n\n— The Growth Adda';
  return { subject: `${head}${forWhat ? ' · ' + forWhat : ''}`.slice(0, 140), html, text };
}

// ─── Matching: what a member asked for → which tenders are theirs ───
// A tender matches when it is in one of their groups (or has one of their keywords) AND it is in their area.
// Area = chosen states or cities; none chosen means all India. A tender not read by the AI yet has no
// location, so it is still sent, marked "location PDF mein dekhiye", rather than missed.
const low = (s) => String(s || '').toLowerCase().trim();

function wants(p) {
  return {
    cats: new Set(p.alert_categories || []),
    kws: (p.alert_keywords || []).map(low).filter(Boolean),
    states: new Set((p.alert_states || []).map(low).filter(Boolean)),
    cities: (p.alert_cities || []).map(low).filter(Boolean),
  };
}

function matches(w, t) {
  const a = t.ai || {};
  const hay = low([t.title, t.ministry, t.department, a.plain_title, a.summary].join(' '));
  const what = (w.cats.size && w.cats.has(t.category || 'other')) || w.kws.some((k) => hay.includes(k));
  if (!what) return false;
  if (!w.states.size && !w.cities.length) return true;
  const st = low(a.state || t.state), city = low(a.city);
  if (!st && !city) return 'unknown';
  return (st && w.states.has(st)) || (city && w.cities.some((c) => city.includes(c) || c.includes(city))) || false;
}

const hasWish = (w) => w.cats.size || w.kws.length;

function alertTitle(p) {
  const names = (p.alert_categories || []).map((id) => C.BY_ID[id] && C.BY_ID[id].label).filter(Boolean);
  const where = [].concat(p.alert_cities || [], p.alert_states || []).filter(Boolean);
  return [names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : ''), where.slice(0, 2).join(', ') + (where.length > 2 ? ' +' + (where.length - 2) : '')].filter(Boolean).join(' · ');
}

// Daily: each paid member with alerts on gets one email with the new tenders that match them.
async function sendAlerts() {
  const { sendMail, mailConfigured } = require('./_mail');
  if (!mailConfigured()) return { skipped: 'SMTP not configured' };
  const now = new Date();
  const [profiles, subs] = await Promise.all([
    db('tender_profiles?select=email,alert_keywords,alert_categories,alert_states,alert_cities,last_alert_at&alerts_on=eq.true'),
    db(`tender_subs?select=email&valid_until=gt.${q(now.toISOString())}`),
  ]);
  const active = new Set(subs.map((s) => s.email));
  const since = new Date(now.getTime() - 3 * 86400e3).toISOString();
  const fresh = await db(`tenders?select=bid_id,bid_number,title,category,ministry,department,state,value_inr,end_at,created_at,ai&created_at=gt.${q(since)}&end_at=gt.${q(now.toISOString())}&order=created_at.desc&limit=3000`);
  let sent = 0;
  for (const p of profiles) {
    if (!active.has(p.email) && !isAdmin(p.email)) continue;
    const w = wants(p);
    if (!hasWish(w)) continue;
    const after = p.last_alert_at ? new Date(p.last_alert_at) : new Date(now.getTime() - 86400e3);
    const hits = [];
    for (const t of fresh) {
      if (new Date(t.created_at) <= after) continue;
      const m = matches(w, t);
      if (m) hits.push(Object.assign({}, t, { where_unknown: m === 'unknown' }));
    }
    // Known-location matches first, then the ones still waiting for the AI read.
    hits.sort((x, y) => x.where_unknown - y.where_unknown);
    if (!hits.length) continue;
    try {
      await sendMail({ to: p.email, ...alertEmail(hits.slice(0, 30), alertTitle(p), hits.length) });
      sent++;
      await db(`tender_profiles?email=eq.${q(p.email)}`, { method: 'PATCH', prefer: 'return=minimal', body: { last_alert_at: now.toISOString() } });
    } catch (e) { console.error('[tenders] alert failed', p.email, e.message); }
  }
  return { profiles: profiles.length, sent };
}

module.exports = { plans, subscription, isPro, activatePlan, publicRow, newToken, checkToken, fromGem, pdfKey, analyze, aiConfigured, sendAlerts, wants, matches };
