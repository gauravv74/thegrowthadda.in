// POST /api/create-order { course_id } → Razorpay order for the logged-in user.
// Price always comes from the database, never from the browser.
const { env, json, handler, readJson, httpError, getUser, db, q, isEnrolled, razorpay } = require('./_lib');
const { applyCoupon } = require('./_coupons');

module.exports = handler(['POST'], async (req, res) => {
  const user = await getUser(req);
  const { course_id, coupon } = await readJson(req);
  if (!course_id) throw httpError(400, 'course_id missing');

  const [course] = await db(`courses?select=id,title,price_paise&published=eq.true&id=eq.${q(course_id)}`);
  if (!course) throw httpError(404, 'Course not found');
  if (await isEnrolled(user.email, course.id)) return json(res, 409, { error: 'You already own this course', already: true });

  // Optional coupon: re-checked here, so a tampered page can't lower the price.
  const deal = coupon ? applyCoupon(coupon, course) : null;
  const amount = deal ? deal.amount_paise : course.price_paise;

  const order = await razorpay('orders', {
    method: 'POST',
    body: {
      amount,
      currency: 'INR',
      receipt: ('tga_' + Date.now()).slice(0, 40),
      notes: { course_id: course.id, email: user.email, coupon: deal ? deal.code : '' },
    },
  });

  await db('orders', {
    method: 'POST',
    prefer: 'return=minimal',
    body: {
      id: order.id, email: user.email, course_id: course.id, amount_paise: amount, status: 'created',
      raw: deal ? { coupon: deal.code, list_price_paise: course.price_paise, off_paise: deal.off_paise } : null,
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
  });
});
