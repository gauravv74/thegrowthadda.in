// GET /api/video?lesson=<uuid> → short-lived signed link to the lesson video (only for buyers / admins).
const { json, handler, httpError, getUser, db, q, isAdmin, isEnrolled, signedVideoUrl } = require('./_lib');

module.exports = handler(['GET'], async (req, res) => {
  const user = await getUser(req);
  const lessonId = new URL(req.url, 'http://x').searchParams.get('lesson') || '';
  if (!/^[0-9a-f-]{36}$/i.test(lessonId)) throw httpError(400, 'Invalid lesson id');

  const [lesson] = await db(`lessons?select=id,course_id,video_key&id=eq.${q(lessonId)}`);
  if (!lesson) throw httpError(404, 'Lesson not found');
  if (!isAdmin(user.email) && !(await isEnrolled(user.email, lesson.course_id))) {
    throw httpError(403, 'You have not purchased this course');
  }
  if (!lesson.video_key) throw httpError(404, 'Video for this lesson is not uploaded yet');

  if (/^https?:\/\//i.test(lesson.video_key)) return json(res, 200, { url: lesson.video_key, expires_in: null });
  json(res, 200, signedVideoUrl(lesson.video_key));
});
