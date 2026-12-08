// Coupon codes. Checked on the server only: the browser never decides the price.
// off_paise: flat discount in paise (50000 = ₹500). courses: null = every course, or a list of course ids.
// expires: null = never, or an ISO date like '2027-01-31T23:59:59+05:30'. Add or remove a line and push to change.
const COUPONS = {
  GEM500: { off_paise: 50000, courses: null, expires: null },
};

const MIN_PAISE = 100; // Razorpay needs at least ₹1

// Returns { code, off_paise, amount_paise } or throws a message the buyer can read.
function applyCoupon(raw, course) {
  const code = String(raw || '').trim().toUpperCase();
  const c = COUPONS[code];
  const bad = (m) => Object.assign(new Error(m), { status: 400, expose: true });
  if (!c) throw bad('Ye coupon code sahi nahi hai');
  if (c.expires && Date.now() > Date.parse(c.expires)) throw bad('Ye coupon expire ho chuka hai');
  if (c.courses && !c.courses.includes(course.id)) throw bad('Ye coupon is course pe nahi chalta');
  const amount = Math.max(MIN_PAISE, course.price_paise - c.off_paise);
  return { code, off_paise: course.price_paise - amount, amount_paise: amount };
}

module.exports = { applyCoupon };
