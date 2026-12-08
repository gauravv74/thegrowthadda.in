// Coupon codes, managed from /admin.html (Coupons tab). Checked on the server only: the browser never decides the price.
// Stored as one JSON file in a PRIVATE Supabase Storage bucket ("config/coupons.json"), so no database migration is needed.
// Coupon: { code, type: 'flat'|'percent', value (₹ or %), courses: [] = all courses | ['gem-live', ...],
//           active, expires: 'YYYY-MM-DD' | null (valid through that day, IST), max_uses: number | null, note }
const { env, db, q } = require('./_lib');

const BUCKET = 'config', FILE = 'coupons.json';
const DEFAULTS = [{ code: 'GEM500', type: 'flat', value: 500, courses: [], active: true, expires: null, max_uses: null, note: 'Default ₹500 off' }];
const MIN_PAISE = 100; // Razorpay needs at least ₹1
let cache = null, cacheAt = 0;

function headers(extra) {
  const k = env('SUPABASE_SERVICE_ROLE_KEY');
  return { apikey: k, Authorization: 'Bearer ' + k, ...extra };
}
const base = () => env('SUPABASE_URL') + '/storage/v1';

async function loadCoupons(fresh) {
  if (!fresh && cache && Date.now() - cacheAt < 20000) return cache;
  const r = await fetch(`${base()}/object/${BUCKET}/${FILE}`, { headers: headers() });
  let list;
  if (r.ok) list = JSON.parse((await r.text()) || '[]');
  else if (r.status === 400 || r.status === 404) list = DEFAULTS; // not created yet
  else throw new Error('Could not load coupons: ' + r.status);
  cache = list; cacheAt = Date.now();
  return list;
}

async function saveCoupons(list) {
  // Create the private bucket the first time (409 = already there).
  const b = await fetch(`${base()}/bucket`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }) });
  if (!b.ok && b.status !== 409 && b.status !== 400) throw new Error('Could not create config bucket: ' + b.status);
  const r = await fetch(`${base()}/object/${BUCKET}/${FILE}`, {
    method: 'POST', headers: headers({ 'Content-Type': 'application/json', 'x-upsert': 'true', 'Cache-Control': 'no-cache' }), body: JSON.stringify(list, null, 1),
  });
  if (!r.ok) throw new Error('Could not save coupons: ' + r.status + ' ' + (await r.text()).slice(0, 200));
  cache = list; cacheAt = Date.now();
}

// Paid orders that used each code.
async function usage() {
  const rows = await db('orders?select=raw&status=eq.paid&raw->>coupon=not.is.null&limit=5000');
  const n = {};
  rows.forEach((r) => { const c = r.raw && r.raw.coupon; if (c) n[c] = (n[c] || 0) + 1; });
  return n;
}

function normalize(c) {
  const code = String(c.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw Object.assign(new Error('Code: 3–30 letters/numbers only (e.g. GEM500)'), { status: 400, expose: true });
  const type = c.type === 'percent' ? 'percent' : 'flat';
  const value = Number(c.value);
  if (!(value > 0) || (type === 'percent' && value > 100)) throw Object.assign(new Error(type === 'percent' ? 'Discount must be 1–100%' : 'Discount must be ₹1 or more'), { status: 400, expose: true });
  const expires = c.expires && /^\d{4}-\d{2}-\d{2}$/.test(c.expires) ? c.expires : null;
  const max = Number(c.max_uses);
  return {
    code, type, value, courses: Array.isArray(c.courses) ? c.courses.filter(Boolean).map(String) : [],
    active: c.active !== false, expires, max_uses: max > 0 ? Math.floor(max) : null, note: String(c.note || '').slice(0, 200),
  };
}

// Returns { code, off_paise, amount_paise } or throws a message the buyer can read.
async function applyCoupon(raw, course) {
  const code = String(raw || '').trim().toUpperCase();
  const bad = (m) => Object.assign(new Error(m), { status: 400, expose: true });
  const c = (await loadCoupons()).find((x) => x.code === code);
  if (!c || !c.active) throw bad('Ye coupon code sahi nahi hai');
  if (c.expires && Date.now() > Date.parse(c.expires + 'T23:59:59+05:30')) throw bad('Ye coupon expire ho chuka hai');
  if (c.courses && c.courses.length && !c.courses.includes(course.id)) throw bad('Ye coupon is course pe nahi chalta');
  if (c.max_uses) {
    const used = (await db(`orders?select=id&status=eq.paid&raw->>coupon=eq.${q(code)}&limit=${c.max_uses}`)).length;
    if (used >= c.max_uses) throw bad('Is coupon ki limit poori ho gayi');
  }
  const off = c.type === 'percent' ? Math.round(course.price_paise * c.value / 100) : Math.round(c.value * 100);
  const amount = Math.max(MIN_PAISE, course.price_paise - off);
  return { code, off_paise: course.price_paise - amount, amount_paise: amount };
}

module.exports = { applyCoupon, loadCoupons, saveCoupons, usage, normalize };
