// POST /api/verify-payment { razorpay_order_id, razorpay_payment_id, razorpay_signature }
// Called by Razorpay Checkout's success handler. Verifies the signature, then grants the course.
const { env, json, handler, readJson, httpError, getUser, db, q, grant, hmacHex, safeEqual } = require('./_lib');

module.exports = handler(['POST'], async (req, res) => {
  const user = await getUser(req);
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sig } = await readJson(req);
  if (!orderId || !paymentId || !sig) throw httpError(400, 'Payment details missing');

  const expected = hmacHex(env('RAZORPAY_KEY_SECRET', ''), orderId + '|' + paymentId);
  if (!env('RAZORPAY_KEY_SECRET') || !safeEqual(expected, sig)) throw httpError(400, 'Payment could not be verified');

  const [order] = await db(`orders?select=id,email,course_id,amount_paise,status&id=eq.${q(orderId)}`);
  if (!order) throw httpError(404, 'Order not found');
  if (order.email !== user.email) throw httpError(403, 'This order belongs to another account');

  await grant({ email: order.email, course_id: order.course_id, source: 'razorpay', payment_id: paymentId, amount_paise: order.amount_paise });
  await db(`orders?id=eq.${q(orderId)}`, {
    method: 'PATCH', prefer: 'return=minimal',
    body: { status: 'paid', payment_id: paymentId, updated_at: new Date().toISOString() },
  });

  json(res, 200, { ok: true, course_id: order.course_id });
});
