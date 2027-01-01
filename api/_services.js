// "Hum tender bhar denge": paid services. Not courses, so nothing is unlocked and no login is needed.
// The price lives here (server only). Orders carry raw.service and no course_id.
const { db, q, realEmail, buyerPhone } = require('./_lib');

const SERVICES = {
  'tender-product': { id: 'tender-product', title: 'Tender Filing: Product', price_paise: 149900 },
  'tender-service': { id: 'tender-service', title: 'Tender Filing: Service', price_paise: 199900 },
};
const serviceOf = (id) => (Object.hasOwn(SERVICES, String(id)) ? SERVICES[id] : null);

// Called by verify-payment and by the webhook, in any order and more than once.
// The filters in each PATCH let only the first caller through, so the owners get each mail once.
async function servicePaid({ order, payment_id, email, phone, amount_paise }) {
  const s = serviceOf(order.raw.service), now = () => new Date().toISOString();
  const first = await db(`orders?id=eq.${q(order.id)}&status=eq.created`, {
    method: 'PATCH', prefer: 'return=representation', body: { status: 'paid', payment_id, updated_at: now() },
  });
  // Re-read: the other caller may have saved the buyer's details a moment ago.
  const [o] = await db(`orders?select=email,raw&id=eq.${q(order.id)}`);
  const em = realEmail(o.email) || realEmail(email), ph = buyerPhone(o.raw.contact) || buyerPhone(phone);
  const fresh = (em && em !== o.email) || (ph && ph !== o.raw.contact);
  const isNew = first.length > 0;
  if (fresh) {
    await db(`orders?id=eq.${q(order.id)}`, {
      method: 'PATCH', prefer: 'return=minimal', body: { email: em || null, raw: { ...o.raw, contact: ph || null }, updated_at: now() },
    });
  }
  if (isNew || fresh) await sendMails({ s, tender: await tenderLine(o.raw.filing_tender), email: em, phone: ph, amount_paise: amount_paise || order.amount_paise, payment_id, toBuyer: !!em && em !== o.email || isNew && !!em });
  return { email: em || null, phone: ph || null };
}

// The tender the buyer came from, for the mails. Never blocks the payment.
async function tenderLine(id) {
  if (!id) return null;
  try {
    const [t] = await db(`tenders?select=title,bid_number&bid_id=eq.${Number(id)}`);
    return t ? { title: String(t.title || '').split(',')[0].slice(0, 120), number: t.bid_number || String(id) } : null;
  } catch (e) { console.error('[filing] tender lookup failed:', e.message); return null; }
}

// Errors are only logged: a mail problem must never break a payment.
async function sendMails({ s, tender, email, phone, amount_paise, payment_id, toBuyer }) {
  const { sendMail, mailConfigured, filingAlert, filingEmail } = require('./_mail');
  if (!mailConfigured()) { console.warn('[mail] SMTP not configured; skipped tender filing mails'); return; }
  const owners = [...new Set(String(process.env.ADMIN_EMAILS || '').toLowerCase().split(/[\s,]+/).filter(Boolean))];
  const jobs = owners.map((to) => ['filing alert', { to, ...filingAlert({ service: s, tender, email, phone, amount_paise, payment_id }) }]);
  if (toBuyer) jobs.push(['filing receipt', { to: email, ...filingEmail({ service: s, tender, amount_paise, payment_id }) }]);
  await Promise.all(jobs.map(([label, m]) => sendMail(m).then(() => console.log(`[mail] ${label} sent`), (e) => console.error(`[mail] ${label} failed:`, e.message))));
}

module.exports = { SERVICES, serviceOf, servicePaid };
