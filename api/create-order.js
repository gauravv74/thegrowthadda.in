// POST /api/create-order { course_id, coupon?, email?, phone? } → Razorpay order.
// Logged in: the account email is used. Guest ("Buy Now" without login): email is optional here;
// buyers pay first and give the email on the thank-you page (see verify-payment.js).
// qr: true → a one-time Razorpay UPI QR instead of an order: no phone or email is asked before paying.
// Price always comes from the database, never from the browser.
const { env, json, handler, readJson, httpError, optionalUser, db, q, realEmail, isEnrolled, razorpay } = require('./_lib');
const { applyCoupon, loadCoupons } = require('./_coupons');
const { browserInfo } = require('./_capi');
const { qrKey } = require('./_pay');
const { readQr } = require('./_qr');
const QR_SECONDS = 15 * 60;

module.exports = handler(['POST'], async (req, res) => {
  const body = await readJson(req);
  const { course_id, coupon } = body;
  if (!course_id) throw httpError(400, 'course_id missing');
  const login = await optionalUser(req);
  const email = login ? login.email : String(body.email || '').trim().toLowerCase();
  if (email && !realEmail(email)) throw httpError(400, 'Sahi email daaliye');
  const phone = String(body.phone || '').replace(/\D/g, '').slice(-10);
  const user = { email };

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

  const raw = { guest: !login, phone: phone || null, meta: browserInfo(req, body), ...(deal ? { coupon: deal.code, list_price_paise: course.price_paise, off_paise: deal.off_paise } : {}) };

  if (body.qr) {
    const qr = await razorpay('payments/qr_codes', {
      method: 'POST',
      body: { type: 'upi_qr', name: 'The Growth Adda', usage: 'single_use', fixed_amount: true, payment_amount: amount, description: course.title, close_by: Math.floor(Date.now() / 1000) + QR_SECONDS, notes: { course_id: course.id } },
    });
    // The link opens UPI apps on phones. If it can't be read, the page still shows the QR picture.
    const link = async () => {
      const r = await fetch(qr.image_url, { signal: AbortSignal.timeout(5000) });
      const v = readQr(Buffer.from(await r.arrayBuffer())) || '';
      return /^upi:\/\/pay\?/.test(v) && Number(new URLSearchParams(v.split('?')[1]).get('am')) * 100 === amount ? v : null;
    };
    const [upi] = await Promise.all([
      link().catch((e) => { console.error('[qr] link not read:', e.message); return null; }),
      db('orders', { method: 'POST', prefer: 'return=minimal', body: { id: qr.id, email: email || null, course_id: course.id, amount_paise: amount, status: 'created', raw: { ...raw, qr: true } } }),
    ]);
    return json(res, 200, { qr_id: qr.id, key: qrKey(qr.id), image: qr.image_url, upi, amount, seconds: QR_SECONDS, course_title: course.title });
  }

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
      raw,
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
