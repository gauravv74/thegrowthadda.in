// Shared helpers for the course portal API (Vercel serverless functions).
// Files starting with "_" inside /api are not exposed as routes by Vercel.
// No npm dependencies: Supabase REST, Razorpay REST and Oracle S3 signing via fetch + crypto.
const crypto = require('crypto');

// Trimmed: values pasted into Vercel can carry a stray newline (broke the webhook signature once).
const env = (k, d) => { const v = process.env[k] == null ? '' : String(process.env[k]).trim(); return v !== '' ? v : d; };

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

// Read the raw request body ourselves (the Razorpay webhook signature needs the exact bytes).
function readRaw(req) {
  if (req._rawBody != null) return Promise.resolve(req._rawBody);
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve((req._rawBody = Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readRaw(req);
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw httpError(400, 'Invalid JSON'); }
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// Wrap a handler: method check + uniform error JSON.
function handler(methods, fn) {
  return async (req, res) => {
    try {
      if (!methods.includes(req.method)) throw httpError(405, 'Method not allowed');
      await fn(req, res);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error('[api]', e);
      json(res, status, { error: status >= 500 && !e.expose ? 'Server error' : e.message });
    }
  };
}

function need(...keys) {
  const missing = keys.filter((k) => !env(k));
  if (missing.length) {
    console.error('[api] missing env:', missing.join(', '));
    throw Object.assign(httpError(503, 'Portal setup is incomplete. Please contact the admin.'), { expose: true });
  }
}

// ─── Supabase ───
async function getUser(req) {
  need('SUPABASE_URL', 'SUPABASE_ANON_KEY');
  const m = /^Bearer\s+(.+)$/i.exec(req.headers['authorization'] || '');
  if (!m) throw httpError(401, 'Login required');
  const r = await fetch(env('SUPABASE_URL') + '/auth/v1/user', {
    headers: { apikey: env('SUPABASE_ANON_KEY'), Authorization: 'Bearer ' + m[1] },
  });
  if (!r.ok) throw httpError(401, 'Session expired, please log in again');
  const u = await r.json();
  if (!u || !u.email) throw httpError(401, 'Login required');
  return { id: u.id, email: String(u.email).toLowerCase() };
}

// Same as getUser, but returns null when no login header is sent (guest checkout).
async function optionalUser(req) {
  if (!/^Bearer\s+\S/i.test(req.headers['authorization'] || '')) return null;
  return getUser(req);
}

// PostgREST call with the service-role key (bypasses RLS). Server only.
async function db(path, { method = 'GET', body, prefer } = {}) {
  need('SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  const headers = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(env('SUPABASE_URL') + '/rest/v1/' + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Supabase ${method} ${path} → ${r.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

const q = encodeURIComponent;

// Checkout fills Razorpay's mobile field with our own number (js/checkout.js), so it is never the buyer's.
const OUR_PHONE = '8007974088';
function buyerPhone(v) {
  const d = String(v || '').replace(/\D/g, '').slice(-10);
  return /^[6-9]\d{9}$/.test(d) && d !== OUR_PHONE ? '+91' + d : null;
}

// Razorpay sends "void@razorpay.com" when the buyer gave no email. Returns '' unless it is a usable address.
function realEmail(v) {
  const e = String(v || '').trim().toLowerCase();
  return e.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && !/^void@/.test(e) ? e : '';
}

function adminEmails() {
  return [...new Set(String(env('ADMIN_EMAILS', '')).toLowerCase().split(/[\s,]+/).filter(Boolean))];
}

function isAdmin(email) {
  return !!email && adminEmails().includes(String(email).toLowerCase());
}

async function isEnrolled(email, courseId) {
  const rows = await db(`enrollments?select=course_id&email=eq.${q(email)}&course_id=eq.${q(courseId)}`);
  return rows.length > 0;
}

async function grant({ email, course_id, source, payment_id = null, amount_paise = null, granted_by = null, phone = null }) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, 'Please enter a valid email');
  const rows = await db('enrollments?on_conflict=email,course_id', {
    method: 'POST',
    prefer: 'resolution=ignore-duplicates,return=representation',
    body: { email, course_id, source, payment_id, amount_paise, granted_by },
  });
  const isNew = Array.isArray(rows) && rows.length > 0;
  // Only the first grant is new, so the webhook and verify-payment never send these twice.
  if (isNew) await sendEnrollmentEmails({ email, course_id, source, payment_id, amount_paise, granted_by, phone });
  return { isNew };
}

// "Your course is ready" to the student, plus an alert to each owner in ADMIN_EMAILS.
// Never blocks access: errors are only logged.
async function sendEnrollmentEmails(e) {
  const { sendMail, mailConfigured, accessEmail, enrollmentAlert } = require('./_mail');
  if (!mailConfigured()) { console.warn('[mail] SMTP not configured; skipped enrolment emails'); return; }
  const [found] = await db(`courses?select=id,title&id=eq.${q(e.course_id)}`).catch(() => []);
  const course = found || { id: e.course_id };
  const send = async (label, to, make) => {
    try {
      await sendMail({ to, ...make() });
      console.log(`[mail] ${label} sent for`, e.course_id);
    } catch (err) {
      console.error(`[mail] ${label} failed:`, err.message);
    }
  };
  await Promise.all([
    send('access email', e.email, () => accessEmail({ email: e.email, course })),
    ...adminEmails().map((to) => send('enrolment alert', to, () => enrollmentAlert({ ...e, course }))),
  ]);
}

// ─── Razorpay ───
function razorpayAuth() {
  need('RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET');
  return 'Basic ' + Buffer.from(env('RAZORPAY_KEY_ID') + ':' + env('RAZORPAY_KEY_SECRET')).toString('base64');
}

async function razorpay(path, { method = 'GET', body } = {}) {
  const r = await fetch('https://api.razorpay.com/v1/' + path, {
    method,
    headers: { Authorization: razorpayAuth(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error(`[api] Razorpay ${path} → ${r.status}: ${JSON.stringify(data)}`);
    throw Object.assign(httpError(502, 'Could not start the payment. Please try again in a few minutes.'), { expose: true });
  }
  return data;
}

function hmacHex(secret, data) {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ─── Oracle Object Storage (S3-compatible API) presigned GET ───
const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
const rfc3986 = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

// AWS SigV4 query-string signing. Exported for the unit test against AWS's published example.
function presignV4({ host, path, region, accessKey, secretKey, expires, now = new Date(), protocol = 'https', method = 'GET', query = {} }) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${region}/s3/aws4_request`;
  const params = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKey}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host',
    ...query,
  };
  const qs = Object.keys(params).sort().map((k) => `${rfc3986(k)}=${rfc3986(params[k])}`).join('&');
  const canonical = [method, path, qs, `host:${host}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const sts = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonical)].join('\n');
  let k = hmac('AWS4' + secretKey, date);
  k = hmac(k, region); k = hmac(k, 's3'); k = hmac(k, 'aws4_request');
  const sig = crypto.createHmac('sha256', k).update(sts).digest('hex');
  return `${protocol}://${host}${path}?${qs}&X-Amz-Signature=${sig}`;
}

// Presigned URL for any S3 call on one object in the course bucket (uploads use PUT/POST/DELETE).
function ociObjectUrl(objectKey, { method = 'GET', query = {}, expires = 3600 } = {}) {
  need('OCI_S3_ENDPOINT', 'OCI_REGION', 'OCI_BUCKET', 'OCI_ACCESS_KEY', 'OCI_SECRET_KEY');
  const host = new URL(env('OCI_S3_ENDPOINT')).host;
  const path = '/' + rfc3986(env('OCI_BUCKET')) + '/' + objectKey.split('/').map(rfc3986).join('/');
  return presignV4({ host, path, region: env('OCI_REGION'), accessKey: env('OCI_ACCESS_KEY'), secretKey: env('OCI_SECRET_KEY'), expires, method, query });
}

function signedVideoUrl(objectKey) {
  need('OCI_S3_ENDPOINT', 'OCI_REGION', 'OCI_BUCKET', 'OCI_ACCESS_KEY', 'OCI_SECRET_KEY');
  const host = new URL(env('OCI_S3_ENDPOINT')).host;
  const path = '/' + rfc3986(env('OCI_BUCKET')) + '/' + objectKey.split('/').map(rfc3986).join('/');
  const expires = Math.min(Number(env('VIDEO_LINK_TTL', 7200)) || 7200, 604800);
  return {
    url: presignV4({ host, path, region: env('OCI_REGION'), accessKey: env('OCI_ACCESS_KEY'), secretKey: env('OCI_SECRET_KEY'), expires }),
    expires_in: expires,
  };
}

module.exports = {
  env, json, readRaw, readJson, httpError, handler, need,
  getUser, optionalUser, db, q, realEmail, buyerPhone, isAdmin, isEnrolled, grant,
  razorpay, hmacHex, safeEqual,
  presignV4, signedVideoUrl, ociObjectUrl,
};
