// GET /api/me → { email, admin }
const { json, handler, getUser, isAdmin } = require('./_lib');

module.exports = handler(['GET'], async (req, res) => {
  const user = await getUser(req);
  json(res, 200, { email: user.email, admin: isAdmin(user.email) });
});
