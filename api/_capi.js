// Meta Conversions API: sends the course Purchase from the server as well as the browser pixel.
// Same event_id (the Razorpay order id) on both sides, so Meta counts the sale once.
// Off until META_CAPI_TOKEN is set in Vercel. Never throws: tracking must not break a payment.
const crypto = require('crypto');
const { env } = require('./_lib');

const PIXEL = '1121105617218977';
const PAGES = { 'gem-recorded': 'gem-recorded-course.html', 'gem-live': 'gem-live-course.html', 'gem-masterclass': 'masterclass-9.html' };
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const cut = (v, n) => String(v || '').slice(0, n) || undefined;

// What the browser knows at Pay Now, kept on the order so the webhook can use it too.
function browserInfo(req, body) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const id = (v) => (/^fb\.\d\.\d+\.[\w.-]{1,400}$/.test(v || '') ? v : undefined);
  return { ip: cut(ip, 60), ua: cut(req.headers['user-agent'], 400), fbp: id(body.fbp), fbc: id(body.fbc) };
}

async function sendPurchase({ order, email, phone }) {
  const token = env('META_CAPI_TOKEN');
  if (!token || !order || !order.course_id) return false;
  const b = (order.raw && order.raw.meta) || {};
  const digits = String(phone || (order.raw && order.raw.phone) || '').replace(/\D/g, '');
  const ph = digits.length === 10 ? '91' + digits : digits;
  const event = {
    event_name: 'Purchase', event_time: Math.floor(Date.now() / 1000), event_id: order.id, action_source: 'website',
    event_source_url: env('SITE_URL', 'https://thegrowthadda.peerpays.in').replace(/\/+$/, '') + '/' + (PAGES[order.course_id] || ''),
    user_data: {
      em: email ? [sha(email.trim().toLowerCase())] : undefined, ph: ph ? [sha(ph)] : undefined, country: [sha('in')],
      client_ip_address: b.ip, client_user_agent: b.ua, fbp: b.fbp, fbc: b.fbc,
    },
    custom_data: { currency: 'INR', value: order.amount_paise / 100, content_ids: [order.course_id], content_type: 'product', content_name: order.course_id, num_items: 1, order_id: order.id },
  };
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${PIXEL}/events`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ data: [event], test_event_code: env('META_CAPI_TEST_CODE') }), signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) console.error('[capi] Purchase failed:', r.status, (await r.text()).slice(0, 300));
    return r.ok;
  } catch (e) { console.error('[capi] Purchase failed:', e.message); return false; }
}

module.exports = { browserInfo, sendPurchase };
