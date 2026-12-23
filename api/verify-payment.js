// POST /api/verify-payment { razorpay_order_id, razorpay_payment_id, razorpay_signature, email?, phone? }
//   or, for the UPI QR checkout, { qr_id, key, email?, phone? } → { paid: false } until the money arrives.
// Called after Razorpay Checkout succeeds. Verifies the signature, then grants the course.
// Guests pay first: if we have no email yet the reply is { need_email: true }, and the thank-you page
// calls this again with the email the buyer types. Until then the payment waits in Admin → Unmatched.
const { env, json, handler, readJson, httpError, db, q, razorpay, realEmail, hmacHex, safeEqual } = require('./_lib');
const { settle, qrKey, qrPayment } = require('./_pay');

module.exports = handler(['POST'], async (req, res) => {
  const body = await readJson(req);
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sig, email } = body;
  if (email && !realEmail(email)) throw httpError(400, 'Sahi email daaliye');
  const phone = (/^[6-9]\d{9}$/.exec(String(body.phone || '').replace(/\D/g, '').slice(-10)) || [])[0];

  // UPI QR checkout: no signature, so ask Razorpay whether this QR has been paid.
  if (body.qr_id) {
    if (!env('RAZORPAY_KEY_SECRET') || !safeEqual(qrKey(String(body.qr_id)), body.key)) throw httpError(400, 'Payment could not be verified');
    const [row] = await db(`orders?select=id,email,course_id,amount_paise,status,payment_id,raw&id=eq.${q(body.qr_id)}`);
    if (!row || !row.course_id) throw httpError(404, 'Order not found');
    const payment = row.payment_id ? { id: row.payment_id } : await qrPayment(row);
    if (!payment) return json(res, 200, { paid: false });
    return json(res, 200, { paid: true, ...(await settle({ order: row, payment, email, phone })) });
  }
  if (!orderId || !paymentId || !sig) throw httpError(400, 'Payment details missing');

  const expected = hmacHex(env('RAZORPAY_KEY_SECRET', ''), orderId + '|' + paymentId);
  if (!env('RAZORPAY_KEY_SECRET') || !safeEqual(expected, sig)) throw httpError(400, 'Payment could not be verified');

  const [order] = await db(`orders?select=id,email,course_id,amount_paise,status,raw&id=eq.${q(orderId)}`);
  if (!order) throw httpError(404, 'Order not found');

  // GeM Tenders plan (monthly / yearly) instead of a course.
  if (!order.course_id && order.raw && order.raw.tender_plan) {
    const r = await require('./_tenders').activatePlan({ email: order.email, plan: order.raw.tender_plan, payment_id: paymentId, amount_paise: order.amount_paise });
    await db(`orders?id=eq.${q(orderId)}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'paid', payment_id: paymentId, updated_at: new Date().toISOString() } });
    return json(res, 200, { ok: true, tender_plan: order.raw.tender_plan, valid_until: r.valid_until, amount_paise: order.amount_paise });
  }
  if (!order.course_id) throw httpError(400, 'Course not found on this order');

  const p = realEmail(order.email) ? {} : await razorpay('payments/' + encodeURIComponent(paymentId)).catch(() => ({}));
  json(res, 200, await settle({ order, payment: { id: paymentId, email: p.email, contact: p.contact }, email, phone }));
});