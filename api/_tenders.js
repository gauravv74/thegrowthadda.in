// Shared code for the GeM Tenders section: plans, tokens, GeM rows → our rows, matching and alert emails.
// No AI: each bid's group comes from its GeM category name, and its location from the GeM
// "Consignee Location" search the team saved it from (see extension/hook.js).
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

// ─── What each visitor sees ───
function publicRow(t) {
  return {
    bid_id: t.bid_id, bid_number: t.bid_number, title: t.title, quantity: t.quantity,
    ministry: t.ministry, department: t.department, is_high_value: t.is_high_value,
    start_at: t.start_at, end_at: t.end_at, created_at: t.created_at, category: t.category || 'other',
    state: t.state || null, city: t.city || null, states: t.states || [], cities: t.cities || [],
    gem_url: 'https://bidplus.gem.gov.in/showbidDocument/' + t.bid_id,
  };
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

// ─── Location from the GeM search the bids came from ───
// GeM's Advance Search → "Search by Consignee Location" lists only bids delivering to that state (and city).
// A bid can deliver to several places, so each save adds to its lists.
const titleCase = (x) => String(x || '').trim().toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).slice(0, 60);

function placeFrom(where) {
  if (!where || !where.state) return null;
  const state = C.stateName(titleCase(where.state));
  return { state, city: where.city ? titleCase(where.city) : null };
}

function addPlace(row, old, place) {
  const states = new Set((old && old.states) || []), cities = new Set((old && old.cities) || []);
  if (place) { states.add(place.state); if (place.city) cities.add(place.city); }
  row.states = [...states];
  row.cities = [...cities];
  // No GeM location search behind it: read the place from the buyer's name (state govt departments, city bodies).
  if (!row.states.length) {
    const guess = C.placeFromBuyer(row.ministry || (old && old.ministry), row.department || (old && old.department));
    if (guess) { row.states = [guess.state]; if (guess.city) row.cities = [guess.city]; }
  }
  row.state = (old && old.state) || row.states[0] || null;
  row.city = (old && old.city) || row.cities[0] || null;
  return row;
}

// ─── Emails ───
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const site = () => env('SITE_URL', 'https://thegrowthadda.peerpays.in').replace(/\/+$/, '');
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
  const html = shell('Your GeM Tenders plan is active', `<p style="margin:0 0 16px;font-size:15px;line-height:1.6"><b>${esc(plan.label)}</b> plan, valid till <b>${esc(new Date(until).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' }))}</b>.<br>Ab apna kaam aur area chun lo, roz subah 8 baje aapke tenders email pe aayenge.</p>
<p style="margin:0 0 14px"><a href="${esc(link)}" style="display:inline-block;background:#f2b63c;color:#1d2540;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:10px">Choose my work &amp; area →</a></p>
<p style="margin:0;font-size:14px;line-height:1.6">Login: is email (<b>${esc(email)}</b>) se, 6-digit code aayega. Password nahi chahiye.</p>`);
  const text = `Your GeM Tenders ${plan.label} plan is active till ${new Date(until).toDateString()}.\nChoose your work and area: ${link}\n— The Growth Adda`;
  await sendMail({ to: email, subject: 'GeM Tenders plan active ✓', text, html });
}

function alertEmail(tenders, forWhat, total) {
  const rows = tenders.map((t) => {
    const where = placeText(t) || (t.where_unknown ? 'Location: bid PDF mein dekhiye' : '');
    const meta = [where, t.quantity ? 'Qty ' + Number(t.quantity).toLocaleString('en-IN') : '', 'closes ' + day(t.end_at)].filter(Boolean).join(' · ');
    const cat = C.BY_ID[t.category] || C.BY_ID.other;
    return `<tr><td style="padding:12px 0;border-top:1px solid #eceef4"><div style="font-size:11px;color:#8a90a6;font-weight:bold;margin-bottom:3px">${cat.emoji} ${esc(cat.label.toUpperCase())}</div><a href="${site()}/tender.html?id=${t.bid_id}" style="color:#1d2540;text-decoration:none;font-weight:bold;font-size:15px">${esc(t.title)}</a>
<div style="font-size:13px;color:#5b6280;margin-top:3px">${esc(t.department || t.ministry || '')}</div><div style="font-size:13px;color:#8a90a6;margin-top:2px">${esc(meta)}</div></td></tr>`;
  }).join('');
  const n = total || tenders.length;
  const head = `${n} new GeM tender${n > 1 ? 's' : ''} for you`;
  const more = n > tenders.length ? `<p style="margin:12px 0 0;font-size:13px;color:#5b6280">+${n - tenders.length} aur, website pe dekhiye.</p>` : '';
  const html = shell(head, `${forWhat ? `<p style="margin:0 0 8px;font-size:14px;color:#5b6280">Aapke liye: <b>${esc(forWhat)}</b></p>` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>${more}
<p style="margin:18px 0 0"><a href="${site()}/tenders.html?mine=1" style="display:inline-block;background:#f2b63c;color:#1d2540;text-decoration:none;font-weight:bold;padding:11px 20px;border-radius:10px">See my tenders →</a></p>`);
  const text = (forWhat ? 'For: ' + forWhat + '\n\n' : '') + tenders.map((t) => `• ${t.title}${placeText(t) ? ' (' + placeText(t) + ')' : ''} — ${site()}/tender.html?id=${t.bid_id}`).join('\n') + '\n\n— The Growth Adda';
  return { subject: `${head}${forWhat ? ' · ' + forWhat : ''}`.slice(0, 140), html, text };
}

// ─── Matching: what a member asked for → which tenders are theirs ───
// A tender matches when it is in one of their groups (or has one of their keywords) AND it is in their area.
// Area = chosen states or cities; none chosen means all India. A tender saved without a location search
// (plain "all bids" list) has no location, so it is still sent, marked "PDF mein dekhiye", rather than missed.
const low = (s) => String(s || '').toLowerCase().trim();

function wants(p) {
  return {
    cats: new Set(p.alert_categories || []),
    kws: (p.alert_keywords || []).map(low).filter(Boolean),
    states: new Set((p.alert_states || []).map(low).filter(Boolean)),
    cities: (p.alert_cities || []).map(low).filter(Boolean),
    // States the chosen districts are in: a bid there whose district is not known is still sent, marked.
    cityStates: new Set(Object.entries(C.DISTRICTS).filter(([, ds]) => ds.some((d) => (p.alert_cities || []).map(low).includes(low(d)))).map(([st]) => low(st))),
  };
}

function placeText(t) {
  const cities = t.cities && t.cities.length ? t.cities : t.city ? [t.city] : [];
  const states = t.states && t.states.length ? t.states : t.state ? [t.state] : [];
  const parts = cities.slice(0, 2).concat(states.slice(0, 2));
  return parts.join(', ') + (cities.length + states.length > parts.length ? ' +' : '');
}

function matches(w, t) {
  const hay = low([t.title, t.ministry, t.department].join(' '));
  const what = (w.cats.size && w.cats.has(t.category || 'other')) || w.kws.some((k) => hay.includes(k));
  if (!what) return false;
  if (!w.states.size && !w.cities.length) return true;
  const sts = (t.states && t.states.length ? t.states : [t.state]).map(low).filter(Boolean);
  const cts = (t.cities && t.cities.length ? t.cities : [t.city]).map(low).filter(Boolean);
  if (!sts.length && !cts.length) return 'unknown';
  if (sts.some((x) => w.states.has(x)) || cts.some((x) => w.cities.some((c) => x.includes(c) || c.includes(x)))) return true;
  return !cts.length && sts.some((x) => w.cityStates.has(x)) ? 'unknown' : false;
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
  const fresh = await db(`tenders?select=bid_id,bid_number,title,quantity,category,ministry,department,state,city,states,cities,end_at,created_at&created_at=gt.${q(since)}&end_at=gt.${q(now.toISOString())}&order=created_at.desc&limit=3000`);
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
    // Known-location matches first, then the ones saved without a location.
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

module.exports = { plans, subscription, isPro, activatePlan, publicRow, newToken, checkToken, fromGem, pdfKey, placeFrom, addPlace, sendAlerts, wants, matches };
