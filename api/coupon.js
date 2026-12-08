// POST /api/coupon { course_id, code } → { code, price_paise, off_paise, amount_paise }
// Only a preview for the page. /api/create-order checks the code again before charging.
const { json, handler, readJson, httpError, db, q } = require('./_lib');
const { applyCoupon } = require('./_coupons');

module.exports = handler(['POST'], async (req, res) => {
  const { course_id, code } = await readJson(req);
  if (!course_id || !code) throw httpError(400, 'Coupon code daaliye');
  const [course] = await db(`courses?select=id,price_paise&published=eq.true&id=eq.${q(course_id)}`);
  if (!course) throw httpError(404, 'Course not found');
  json(res, 200, { price_paise: course.price_paise, ...(await applyCoupon(code, course)) });
});
