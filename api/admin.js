// POST /api/admin { action, ... } — only for emails listed in ADMIN_EMAILS.
const { json, handler, readJson, httpError, getUser, db, q, isAdmin, grant } = require('./_lib');

const SLUG = /^[a-z0-9][a-z0-9-]{1,48}$/;

const actions = {
  async list() {
    const [courses, lessons, enrollments, unmatched] = await Promise.all([
      db('courses?select=*&order=sort.asc,created_at.asc'),
      db('lessons?select=*&order=course_id.asc,position.asc'),
      db('enrollments?select=*&order=created_at.desc&limit=500'),
      db('orders?select=*&status=eq.unmatched&order=created_at.desc&limit=100'),
    ]);
    return { courses, lessons, enrollments, unmatched };
  },

  async save_course({ course }) {
    const c = course || {};
    if (!SLUG.test(c.id || '')) throw httpError(400, 'Course ID: lowercase letters, numbers and - only (e.g. gem-recorded)');
    if (!c.title) throw httpError(400, 'Title is required');
    const rupees = Number(c.price_rupees);
    if (!(rupees >= 1)) throw httpError(400, 'Price must be ₹1 or more');
    await db('courses?on_conflict=id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: {
        id: c.id, title: String(c.title).trim(), description: String(c.description || ''),
        price_paise: Math.round(rupees * 100), thumbnail: c.thumbnail || null,
        published: !!c.published, sort: Number(c.sort) || 0,
      },
    });
    return { ok: true };
  },

  async save_lesson({ lesson }) {
    const l = lesson || {};
    if (!l.course_id || !l.title) throw httpError(400, 'Course and title are required');
    const body = {
      course_id: l.course_id, title: String(l.title).trim(), position: Number(l.position) || 0,
      video_key: String(l.video_key || '').trim().replace(/^\/+/, ''), duration: l.duration || null,
    };
    if (l.id) await db(`lessons?id=eq.${q(l.id)}`, { method: 'PATCH', prefer: 'return=minimal', body });
    else await db('lessons', { method: 'POST', prefer: 'return=minimal', body });
    return { ok: true };
  },

  async delete_lesson({ id }) {
    await db(`lessons?id=eq.${q(id)}`, { method: 'DELETE', prefer: 'return=minimal' });
    return { ok: true };
  },

  async grant({ email, course_id }, admin) {
    await grant({ email, course_id, source: 'manual', granted_by: admin });
    return { ok: true };
  },

  async revoke({ email, course_id }) {
    await db(`enrollments?email=eq.${q(String(email).toLowerCase())}&course_id=eq.${q(course_id)}`, {
      method: 'DELETE', prefer: 'return=minimal',
    });
    return { ok: true };
  },

  // Match an "unmatched" Razorpay payment (e.g. old Payment Button) to a course.
  async resolve_payment({ id, email, course_id }, admin) {
    const [o] = await db(`orders?select=*&id=eq.${q(id)}`);
    if (!o) throw httpError(404, 'Payment not found');
    await grant({ email: email || o.email, course_id, source: 'razorpay', payment_id: o.payment_id, amount_paise: o.amount_paise, granted_by: admin });
    await db(`orders?id=eq.${q(id)}`, {
      method: 'PATCH', prefer: 'return=minimal',
      body: { status: 'paid', course_id, email: (email || o.email || '').toLowerCase(), updated_at: new Date().toISOString() },
    });
    return { ok: true };
  },

  async dismiss_payment({ id }) {
    await db(`orders?id=eq.${q(id)}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'dismissed' } });
    return { ok: true };
  },
};

module.exports = handler(['POST'], async (req, res) => {
  const user = await getUser(req);
  if (!isAdmin(user.email)) throw httpError(403, 'You do not have admin access');
  const body = await readJson(req);
  const fn = actions[body.action];
  if (!fn) throw httpError(400, 'Unknown action');
  json(res, 200, await fn(body, user.email));
});
