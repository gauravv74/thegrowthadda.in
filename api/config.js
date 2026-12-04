// GET /api/config → public values the browser needs (all safe to expose).
const { env, json, handler } = require('./_lib');

module.exports = handler(['GET'], async (req, res) => {
  const keyId = env('RAZORPAY_KEY_ID', '');
  const host = String(req.headers.host || '').split(':')[0];
  const local = host === 'localhost' || host === '127.0.0.1';
  // Portal checkout only goes live with every server key set and a LIVE Razorpay key
  // (test keys are fine on localhost). Otherwise landing pages keep the old Pay button.
  const portalReady = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET']
    .every((k) => env(k)) && (keyId.startsWith('rzp_live_') || local);
  json(res, 200, {
    supabaseUrl: env('SUPABASE_URL', ''),
    supabaseAnonKey: env('SUPABASE_ANON_KEY', ''),
    razorpayKeyId: keyId,
    portalReady,
  });
});
