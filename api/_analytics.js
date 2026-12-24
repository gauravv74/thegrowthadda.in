// Site analytics helpers: turn a beacon into a row (api/beacon.js) and build the admin summary (api/admin.js → analytics).
const KINDS = new Set(['view', 'click', 'buy', 'whatsapp', 'video', 'scroll', 'order', 'paid', 'leave']);
const ID = /^[A-Za-z0-9_-]{6,40}$/;
const BOT = /bot|crawl|spider|slurp|preview|headless|python|curl|wget|httpx|scan|monitor|facebookexternalhit|zgrab|lighthouse|vercel/i;
const clip = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const istDay = (t) => new Date(t + 5.5 * 3600000).toISOString().slice(0, 10);

function hostOf(ref) { try { return new URL(ref).hostname.toLowerCase(); } catch { return ''; } }

const SOURCES = [['instagram', 'instagram'], ['ig', 'instagram'], ['facebook', 'facebook'], ['fb', 'facebook'], ['whatsapp', 'whatsapp'],
  ['wa.me', 'whatsapp'], ['google', 'google'], ['youtube', 'youtube'], ['youtu.be', 'youtube'], ['t.co', 'twitter'], ['twitter', 'twitter'],
  ['x.com', 'twitter'], ['linkedin', 'linkedin'], ['telegram', 'telegram'], ['t.me', 'telegram'], ['bing', 'bing']];

// Where the visitor came from, in one word. utm_source wins, then ad click ids, then the referrer, then the in-app browser.
function sourceOf({ ref, utm, ad }, ua) {
  const s = (utm || '').toLowerCase(), host = hostOf(ref);
  for (const [k, name] of SOURCES) if (s && (s === k || s.includes(k) && k.length > 2)) return name + (ad ? ' ads' : '');
  if (s) return s.slice(0, 20);
  if (ad === 'fb') return 'meta ads';
  if (ad === 'g') return 'google ads';
  for (const [k, name] of SOURCES) if (host && k.length > 2 && (host === k || host.endsWith('.' + k) || host.includes(k))) return name;
  if (/Instagram/.test(ua)) return 'instagram';
  if (/FBAN|FBAV/.test(ua)) return 'facebook';
  if (/WhatsApp/.test(ua)) return 'whatsapp';
  if (!host || /thegrowthadda|peerpays/.test(host)) return 'direct';
  return host.slice(0, 40);
}

function deviceOf(ua) {
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Other';
}

function toRow(b, ua) {
  const kind = clip(b.k, 10), vid = clip(b.v, 40), sid = clip(b.s, 40);
  if (!KINDS.has(kind) || !ID.test(vid) || !ID.test(sid) || BOT.test(ua || '')) return null;
  const now = Date.now(), ref = clip(b.r, 300);
  const email = clip(b.e, 120).toLowerCase();
  return {
    ts: new Date(now).toISOString(), day: istDay(now), vid, sid, kind,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null,
    page: clip(b.p, 80) || '/', target: clip(b.t, 80),
    src: kind === 'view' ? sourceOf({ ref, utm: clip(b.u, 40), ad: clip(b.a, 4) }, ua || '') : null,
    camp: kind === 'view' ? clip(b.c, 60) || null : null,
    ref: kind === 'view' ? hostOf(ref).slice(0, 60) || null : null,
    device: deviceOf(ua || ''),
  };
}

// "/gem-recorded-course.html" → "/gem-recorded-course", "/" stays.
const pageName = (p) => (p || '/').replace(/\.html$/, '').replace(/\/index$/, '/') || '/';
const BUYISH = new Set(['buy', 'order', 'paid']);

// students: { email → time of their first enrollment (ms) }. A visitor who was already a student when the
// visit started is left out, so the numbers are about new people. Someone who buys during the visit stays in.
function summary(rows, { days, since, admins = [], students = {} }) {
  const owner = new Set(rows.filter((r) => r.email && admins.includes(r.email)).map((r) => r.vid));
  const firstAt = {};
  for (const r of rows) { const x = Date.parse(r.ts); if (!(r.vid in firstAt) || x < firstAt[r.vid]) firstAt[r.vid] = x; }
  const old = new Set(rows.filter((r) => r.email && students[r.email] != null && students[r.email] < firstAt[r.vid] && !owner.has(r.vid)).map((r) => r.vid));
  rows = rows.filter((r) => !owner.has(r.vid) && !old.has(r.vid) && !/^\/(admin)/.test(r.page || ''));
  const t = (r) => Date.parse(r.ts);

  const firstSrc = {}, firstCamp = {};
  for (const r of rows) if (r.kind === 'view' && !(r.vid in firstSrc)) { firstSrc[r.vid] = r.src || 'direct'; firstCamp[r.vid] = r.camp || ''; }
  const who = (kinds) => new Set(rows.filter((r) => kinds.includes(r.kind)).map((r) => r.vid));
  const visitors = who(['view']), buyers = who(['buy']), orders = who(['order']), paid = who(['paid']), wa = who(['whatsapp']);

  const byDay = {};
  for (const r of rows) {
    const d = byDay[r.day] || (byDay[r.day] = { v: new Set(), views: 0, buy: new Set(), paid: new Set() });
    if (r.kind === 'view') { d.v.add(r.vid); d.views++; }
    if (r.kind === 'buy') d.buy.add(r.vid);
    if (r.kind === 'paid') d.paid.add(r.vid);
  }
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = istDay(Date.now() - i * 86400000), d = byDay[day];
    daily.push({ day, visitors: d ? d.v.size : 0, views: d ? d.views : 0, buy: d ? d.buy.size : 0, paid: d ? d.paid.size : 0 });
  }

  const count = (m, k) => { m[k] = (m[k] || 0) + 1; };
  const top = (m, n) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);
  const src = {}, camp = {}, dev = {}, seenDev = new Set();
  for (const v of visitors) { count(src, firstSrc[v] || 'direct'); if (firstCamp[v]) count(camp, firstCamp[v]); }
  for (const r of rows) if (r.kind === 'view' && !seenDev.has(r.vid)) { seenDev.add(r.vid); count(dev, r.device); }

  // Per source: how many of those visitors went on to click buy / pay.
  const srcRows = top(src, 12).map(([name, people]) => {
    const vs = [...visitors].filter((v) => (firstSrc[v] || 'direct') === name);
    return { name, people, buy: vs.filter((v) => buyers.has(v)).length, paid: vs.filter((v) => paid.has(v)).length };
  });

  // Per page: visitors, scrolled half, buy clicks, WhatsApp clicks, paid.
  const pages = {};
  for (const r of rows) {
    const p = pages[pageName(r.page)] || (pages[pageName(r.page)] = { v: new Set(), half: new Set(), buy: new Set(), wa: new Set(), paid: new Set() });
    if (r.kind === 'view') p.v.add(r.vid);
    if (r.kind === 'scroll' && /50|90/.test(r.target)) p.half.add(r.vid);
    if (r.kind === 'buy') p.buy.add(r.vid);
    if (r.kind === 'whatsapp') p.wa.add(r.vid);
    if (r.kind === 'paid') p.paid.add(r.vid);
  }
  const pageRows = Object.entries(pages).filter(([, p]) => p.v.size).map(([page, p]) => ({ page, people: p.v.size, half: p.half.size, buy: p.buy.size, whatsapp: p.wa.size, paid: p.paid.size }))
    .sort((a, b) => b.people - a.people).slice(0, 25);

  const clicks = {};
  for (const r of rows) if (['click', 'buy', 'whatsapp', 'video'].includes(r.kind)) {
    const k = pageName(r.page) + '\u0000' + r.target, c = clicks[k] || (clicks[k] = { page: pageName(r.page), target: r.target, kind: r.kind, clicks: 0, p: new Set() });
    c.clicks++; c.p.add(r.vid);
  }
  const topClicks = Object.values(clicks).map((c) => ({ page: c.page, target: c.target, kind: c.kind, clicks: c.clicks, people: c.p.size }))
    .sort((a, b) => b.people - a.people || b.clicks - a.clicks).slice(0, 30);

  const funnel = [
    { step: 'Visited site', people: visitors.size },
    { step: 'Scrolled half a page', people: [...who(['scroll'])].filter((v) => visitors.has(v)).length },
    { step: 'Clicked Buy / Pay', people: buyers.size },
    { step: 'Payment window opened', people: orders.size },
    { step: 'Paid', people: paid.size },
  ];

  const sessions = {};
  for (const r of rows) {
    const s = sessions[r.sid] || (sessions[r.sid] = { visitor: r.vid.slice(-6), start: t(r), end: t(r), src: '', camp: '', device: r.device, email: '', steps: [] });
    s.end = Math.max(s.end, t(r));
    if (r.kind === 'view' && !s.src) { s.src = r.src || 'direct'; s.camp = r.camp || ''; }
    if (r.email && !s.email) s.email = r.email;
    if (r.kind === 'leave') continue;
    const label = r.kind === 'view' ? 'opened ' + pageName(r.page) : r.kind === 'buy' ? 'BUY · ' + r.target : r.kind === 'order' ? 'payment opened · ' + r.target
      : r.kind === 'paid' ? 'PAID · ' + r.target : r.kind === 'whatsapp' ? 'WhatsApp · ' + r.target : r.kind === 'video' ? 'video · ' + r.target
      : r.kind === 'scroll' ? 'scrolled ' + r.target : r.target;
    const last = s.steps[s.steps.length - 1];
    if (!last || last.what !== label) s.steps.push({ at: t(r), what: label });
  }
  const recent = Object.values(sessions).sort((a, b) => b.end - a.end).slice(0, 60).map((s) => ({
    ...s, seconds: Math.round((s.end - s.start) / 1000), steps: s.steps.slice(0, 40),
  }));

  return {
    days, since, students_hidden: old.size, visitors: visitors.size, views: rows.filter((r) => r.kind === 'view').length, whatsapp: wa.size,
    buyers: buyers.size, paid: paid.size, daily, sources: srcRows, campaigns: top(camp, 10), devices: top(dev, 6),
    pages: pageRows, clicks: topClicks, funnel, sessions: recent,
  };
}

module.exports = { toRow, summary, istDay, sourceOf };
