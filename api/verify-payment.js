// POST /api/verify-payment { razorpay_order_id, razorpay_payment_id, razorpay_signature }
// Called by Razorpay Checkout's success handler. Verifies the signature, then grants the course
// to the email saved on the order (works for guest checkout too: no login needed).
const { env, json, handler, readJson, httpError, db, q, grant, hmacHex, safeEqual } = require('./_lib');

module.exports = handler(['POST'], async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sig } = await readJson(req);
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

  await grant({ email: order.email, course_id: order.course_id, source: 'razorpay', payment_id: paymentId, amount_paise: order.amount_paise });
  await db(`orders?id=eq.${q(orderId)}`, {
    method: 'PATCH', prefer: 'return=minimal',
    body: { status: 'paid', payment_id: paymentId, updated_at: new Date().toISOString() },
  });

  json(res, 200, { ok: true, course_id: order.course_id, amount_paise: order.amount_paise });
});
