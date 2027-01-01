// POST /api/verify-payment { razorpay_order_id, razorpay_payment_id, razorpay_signature, email?, phone? }
// Called after Razorpay Checkout succeeds. Verifies the signature, then grants the course.
// Guests pay first: if we have no email yet the reply is { need_email: true }, and the thank-you page
// calls this again with the email the buyer types. Until then the payment waits in Admin → Unmatched.
const { env, json, handler, readJson, httpError, db, q, grant, razorpay, realEmail, buyerPhone, hmacHex, safeEqual } = require('./_lib');
const { sendPurchase } = require('./_capi');

module.exports = handler(['POST'], async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sig, email: typed, phone } = await readJson(req);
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
  // Tender filing: nothing to unlock, we only need to know whom to call.
  if (order.raw && order.raw.service) {
    if (typed && !realEmail(typed)) throw httpError(400, 'Sahi email daaliye');
    const p = await razorpay('payments/' + encodeURIComponent(paymentId)).catch(() => ({}));
    const r = await require('./_services').servicePaid({ order, payment_id: paymentId, email: realEmail(typed) || p.email, phone: buyerPhone(phone) || p.contact });
    return json(res, 200, { ok: true, service: order.raw.service, amount_paise: order.amount_paise, email: r.email, need_email: !r.email, need_phone: !r.phone });
  }
  if (!order.course_id) throw httpError(400, 'Course not found on this order');

  let email = realEmail(order.email), contact = buyerPhone(phone) || (order.raw && order.raw.contact);
  if (!email) {
    const p = await razorpay('payments/' + encodeURIComponent(paymentId)).catch(() => ({}));
    contact = contact || buyerPhone(p.contact);
    email = realEmail(p.email) || realEmail(typed);
    if (typed && !email) throw httpError(400, 'Sahi email daaliye');
  }
  if (email) await grant({ email, course_id: order.course_id, source: 'razorpay', payment_id: paymentId, amount_paise: order.amount_paise, phone: contact });
  await db(`orders?id=eq.${q(orderId)}${email ? '' : '&email=is.null'}`, {
    method: 'PATCH', prefer: 'return=minimal',
    body: { status: email ? 'paid' : 'unmatched', ...(email ? { email } : {}), payment_id: paymentId, raw: { ...order.raw, contact: contact || null }, updated_at: new Date().toISOString() },
  });
  // Sent once we know who bought (Meta matches on email / phone). The browser pixel has already counted the sale.
  if (email && order.status !== 'paid') await sendPurchase({ order, email, phone: contact });

  json(res, 200, { ok: true, course_id: order.course_id, amount_paise: order.amount_paise, email: email || null, need_email: !email, need_phone: !contact });
});
