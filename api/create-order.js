// POST /api/create-order { course_id, coupon?, email?, phone? } → Razorpay order.
// Logged in: the account email is used. Guest ("Buy Now" without login): email is optional here;
// buyers pay first and give the email on the thank-you page (see verify-payment.js).
// Price always comes from the database, never from the browser.
const { env, json, handler, readJson, httpError, optionalUser, db, q, realEmail, isEnrolled, razorpay } = require('./_lib');
const { applyCoupon, loadCoupons } = require('./_coupons');
const { browserInfo } = require('./_capi');
const { visitorId } = require('./_analytics');
const { serviceOf } = require('./_services');

module.exports = handler(['POST'], async (req, res) => {
  const body = await readJson(req);
  const { course_id, coupon } = body;
  if (!course_id) throw httpError(400, 'course_id missing');
  const login = await optionalUser(req);
  const email = login ? login.email : String(body.email || '').trim().toLowerCase();
  if (email && !realEmail(email)) throw httpError(400, 'Sahi email daaliye');
  const phone = String(body.phone || '').replace(/\D/g, '').slice(-10);
  const user = { email };

  // Tender filing (product / service): fixed price, no coupon, no course to unlock.
  const service = serviceOf(course_id);
  if (service) {
    const tender = Number(body.tender) > 0 && Number.isSafeInteger(Number(body.tender)) ? Number(body.tender) : null; // opened from a tender page
    const order = await razorpay('orders', {
      method: 'POST',
      body: { amount: service.price_paise, currency: 'INR', receipt: ('tgaf_' + Date.now()).slice(0, 40), notes: { service: service.id, email, phone, ...(tender ? { tender: String(tender) } : {}) } },
    });
    await db('orders', {
      method: 'POST', prefer: 'return=minimal',
      body: {
        id: order.id, email: email || null, course_id: null, amount_paise: service.price_paise, status: 'created',
        raw: { service: service.id, ...(tender ? { filing_tender: tender } : {}), guest: !login, phone: phone || null, meta: browserInfo(req, body), vid: visitorId(body.vid) },
      },
    });
    return json(res, 200, { order_id: order.id, amount: service.price_paise, coupon: null, currency: 'INR', key_id: env('RAZORPAY_KEY_ID'), course_title: service.title, email, phone });
  }

  // Course, "already bought?" and the coupon list are fetched in parallel to keep Pay Now fast.
  const [[course], owned] = await Promise.all([
    db(`courses?select=id,title,price_paise&published=eq.true&id=eq.${q(course_id)}`),
    user.email ? isEnrolled(user.email, course_id) : false,
    coupon ? loadCoupons() : null,
  ]);
  if (!course) throw httpError(404, 'Course not found');
  if (owned) return json(res, 409, { error: 'Ye course is email pe pehle se hai. Isi email se login karke dekhiye.', already: true });

  // Optional coupon: re-checked here, so a tampered page can't lower the price.
  const deal = coupon ? await applyCoupon(coupon, course) : null;
  const amount = deal ? deal.amount_paise : course.price_paise;

  const order = await razorpay('orders', {
    method: 'POST',
    body: {
      amount,
      currency: 'INR',
      receipt: ('tga_' + Date.now()).slice(0, 40),
      notes: { course_id: course.id, email: user.email, phone, coupon: deal ? deal.code : '', guest: login ? '' : '1' },
    },
  });

  await db('orders', {
    method: 'POST',
    prefer: 'return=minimal',
    body: {
      id: order.id, email: user.email || null, course_id: course.id, amount_paise: amount, status: 'created',
      raw: { guest: !login, phone: phone || null, meta: browserInfo(req, body), vid: visitorId(body.vid), ...(deal ? { coupon: deal.code, list_price_paise: course.price_paise, off_paise: deal.off_paise } : {}) },
    },
  });

  json(res, 200, {
    order_id: order.id,
    amount,
    coupon: deal ? deal.code : null,
    currency: 'INR',
    key_id: env('RAZORPAY_KEY_ID'),
    course_title: course.title,
    email: user.email,
    phone,
  });
});
