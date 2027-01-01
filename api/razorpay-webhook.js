// POST /api/razorpay-webhook — Razorpay Dashboard > Webhooks, events: payment.captured, order.paid
// Backup for when the buyer closes the tab before /api/verify-payment runs.
// Payments the portal did not create (e.g. old Payment Buttons) are saved as "unmatched";
// admin can grant them with one click in /admin.html.
const { env, json, handler, readRaw, httpError, db, q, realEmail, buyerPhone, grant, hmacHex, safeEqual } = require('./_lib');
const { sendPurchase } = require('./_capi');

module.exports = handler(['POST'], async (req, res) => {
  const raw = await readRaw(req);
  const secret = env('RAZORPAY_WEBHOOK_SECRET');
  if (!secret) throw httpError(500, 'RAZORPAY_WEBHOOK_SECRET not set');
  if (!safeEqual(hmacHex(secret, raw), req.headers['x-razorpay-signature'])) throw httpError(400, 'Bad signature');

  const evt = JSON.parse(raw);
  if (!['payment.captured', 'order.paid'].includes(evt.event)) return json(res, 200, { ignored: evt.event });

  const p = evt.payload && evt.payload.payment && evt.payload.payment.entity;
  if (!p) return json(res, 200, { ignored: 'no payment' });
  // Same Razorpay account also takes ThetaGrid payments (thetagrid.peerpays.in); its own server handles those.
  if (p.notes && p.notes.app === 'thetagrid') return json(res, 200, { ignored: 'thetagrid' });

  const [order] = p.order_id ? await db(`orders?select=id,email,course_id,amount_paise,status,raw&id=eq.${q(p.order_id)}`) : [];
  // ₹9 single-tender unlock (/t/<bid_id>): just mark it paid, never match it to a course by price.
  if (order && order.raw && order.raw.tender_unlock) {
    await db(`orders?id=eq.${q(order.id)}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'paid', payment_id: p.id, email: (p.email || '').toLowerCase() || order.email || null, raw: { ...order.raw, contact: buyerPhone(p.contact) || order.raw.contact || null }, updated_at: new Date().toISOString() } });
    return json(res, 200, { tender_unlock: true });
  }
  if (p.notes && p.notes.tender_unlock) return json(res, 200, { tender_unlock: true, no_order: true });
  // Tender filing (₹1,499 / ₹1,999): mark it paid and tell the owners.
  if (order && order.raw && order.raw.service) {
    await require('./_services').servicePaid({ order, payment_id: p.id, email: p.email, phone: p.contact, amount_paise: p.amount });
    return json(res, 200, { service: order.raw.service });
  }
  if (order && !order.course_id && order.raw && order.raw.tender_plan) {
    await require('./_tenders').activatePlan({ email: order.email, plan: order.raw.tender_plan, payment_id: p.id, amount_paise: p.amount });
    await db(`orders?id=eq.${q(order.id)}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'paid', payment_id: p.id, updated_at: new Date().toISOString() } });
    return json(res, 200, { tender_plan: true });
  }
  if (order && order.course_id) {
    const email = realEmail(order.email) || realEmail(p.email);
    const now = new Date().toISOString();
    if (email) {
      await grant({ email, course_id: order.course_id, source: 'razorpay', payment_id: p.id, amount_paise: p.amount, phone: buyerPhone(p.contact) });
      await db(`orders?id=eq.${q(order.id)}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'paid', email, payment_id: p.id, updated_at: now } });
    } else {
      // Paid without an email: the thank-you page asks for it. Until then it shows in Admin → Unmatched.
      // The filters stop this from undoing an email the buyer typed a moment ago.
      await db(`orders?id=eq.${q(order.id)}&email=is.null&status=eq.created`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'unmatched', payment_id: p.id, raw: { ...order.raw, contact: buyerPhone(p.contact) }, updated_at: now } });
    }
    if (email && order.status !== 'paid') await sendPurchase({ order, email, phone: buyerPhone(p.contact) });
    return json(res, 200, { granted: !!email, waiting_for_email: !email });
  }

  // Not our order (e.g. old Payment Button on the landing pages).
  // If exactly one published course has this price, grant it to the payer's email automatically.
  const email = realEmail(p.email) || realEmail(p.notes && p.notes.email);
  const byPrice = await db(`courses?select=id&published=eq.true&price_paise=eq.${Number(p.amount) || 0}`);
  if (email && byPrice.length === 1) {
    await grant({ email, course_id: byPrice[0].id, source: 'razorpay', payment_id: p.id, amount_paise: p.amount, granted_by: 'auto:price-match', phone: buyerPhone(p.contact) });
    await db('orders?on_conflict=id', {
      method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
      body: { id: p.id, email, course_id: byPrice[0].id, amount_paise: p.amount, status: 'paid', payment_id: p.id },
    });
    return json(res, 200, { granted: true, matched_by: 'price' });
  }

  // Otherwise keep it for the admin to match by hand.
  await db('orders?on_conflict=id', {
    method: 'POST',
    prefer: 'resolution=ignore-duplicates,return=minimal',
    body: {
      id: p.id, email: email || null,
      amount_paise: p.amount, status: 'unmatched', payment_id: p.id,
      raw: { contact: p.contact, notes: p.notes, method: p.method, order_id: p.order_id, description: p.description },
    },
  });
  json(res, 200, { unmatched: true });
});
