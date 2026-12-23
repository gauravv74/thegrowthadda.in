// A course payment that has been proven (signature, webhook, or read back from Razorpay) → unlock the course.
// No email yet → it waits in Admin → Unmatched, and the thank-you page asks for it.
const { db, q, realEmail, grant, razorpay, env, hmacHex } = require('./_lib');
const { sendPurchase } = require('./_capi');

async function settle({ order, payment, email: typed, phone }) {
  const email = realEmail(order.email) || realEmail(payment.email) || realEmail(typed);
  const contact = (order.raw && order.raw.contact) || payment.contact || phone || null;
  const raw = { ...order.raw, contact, ...(phone ? { phone } : {}) };
  if (email) await grant({ email, course_id: order.course_id, source: 'razorpay', payment_id: payment.id, amount_paise: order.amount_paise });
  // Without an email, never overwrite a row where the buyer has just typed one.
  await db(`orders?id=eq.${q(order.id)}${email ? '' : '&email=is.null'}`, {
    method: 'PATCH', prefer: 'return=minimal',
    body: { status: email ? 'paid' : 'unmatched', ...(email ? { email } : {}), payment_id: payment.id, raw, updated_at: new Date().toISOString() },
  });
  if (order.status === 'created') await sendPurchase({ order, email, phone: contact });
  return { ok: true, course_id: order.course_id, amount_paise: order.amount_paise, email: email || null, need_email: !email };
}

// UPI QR checkout: the row's id is the QR id. The key proves the browser is the one that opened it.
const qrKey = (id) => hmacHex(env('RAZORPAY_KEY_SECRET', '') + '|course-qr', id);
async function qrPayment(order) {
  const r = await razorpay(`payments/qr_codes/${encodeURIComponent(order.id)}/payments?count=5`);
  return (r.items || []).find((p) => p.status === 'captured' && p.amount >= order.amount_paise) || null;
}

module.exports = { settle, qrKey, qrPayment };
