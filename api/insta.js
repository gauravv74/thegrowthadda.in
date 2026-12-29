// GET /api/insta → { followers, following, posts, at } of our Instagram page, for the phone on the home page.
// Read from Instagram's public pages at most once in 20 hours and kept as one small file in Supabase Storage,
// so if Instagram does not answer the last good numbers stay. With nothing saved it answers {} and the page keeps its own.
const { env, handler } = require('./_lib');

const USER = 'thegrowthadda.in', BUCKET = 'site', FILE = 'insta.json', FRESH = 20 * 3600e3;

async function page(path) {
  const r = await fetch(`https://www.instagram.com/${USER}/${path}`, { headers: { 'User-Agent': 'facebookexternalhit/1.1', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('Instagram ' + r.status);
  return r.text();
}
const num = (html, re) => { const m = html.match(re); return m ? Number(m[1].replace(/,/g, '')) : null; };

// The embed page has the exact counts; "following" is only in the profile page's description.
async function read() {
  const [embed, profile] = await Promise.all([page('embed/'), page('').catch(() => '')]);
  const followers = num(embed, /followers_count\\*":(\d+)/) || num(embed, /edge_followed_by\\*":\{\\*"count\\*":(\d+)/);
  if (!followers) throw new Error('Instagram: follower count not found');
  return { followers, posts: num(embed, /posts_count\\*":(\d+)/) || num(profile, /([\d,]+) Posts/), following: num(profile, /([\d,]+) Following/) };
}

function storage(path, opts = {}) {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  return fetch(env('SUPABASE_URL') + '/storage/v1/' + path, { ...opts, headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...opts.headers }, signal: AbortSignal.timeout(5000) });
}
async function load() {
  try { const r = await storage(`object/${BUCKET}/${FILE}`); return r.ok ? await r.json() : null; } catch { return null; }
}
async function save(d) {
  const put = () => storage(`object/${BUCKET}/${FILE}`, { method: 'POST', headers: { 'x-upsert': 'true' }, body: JSON.stringify(d) });
  let r = await put();
  if (!r.ok) { await storage('bucket', { method: 'POST', body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }) }); r = await put(); }
  if (!r.ok) console.error('[insta] save failed', r.status);
}

module.exports = handler(['GET'], async (req, res) => {
  const old = await load();
  let d = old, ok = !!old && Date.now() - new Date(old.at) < FRESH;
  if (!ok) {
    try {
      const n = await read();
      d = { followers: n.followers, posts: n.posts || (old && old.posts) || null, following: n.following || (old && old.following) || null, at: new Date().toISOString() };
      ok = true;
      await save(d).catch((e) => console.error('[insta] save', e.message));
    } catch (e) { console.error('[insta]', e.message); }
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  // Shared cache: visitors do not wait for Instagram. A failed read is tried again after 30 minutes.
  res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${ok ? 3600 : 1800}, stale-while-revalidate=86400`);
  res.end(JSON.stringify(d || {}));
});
