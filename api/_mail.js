// Tiny SMTP client (implicit TLS, port 465) — zero npm deps. Used for "your course is ready" emails.
const tls = require('tls');
const crypto = require('crypto');

const env = (k, d = '') => (process.env[k] || d).trim();

function mailConfigured() {
  return !!(env('SMTP_HOST') && env('SMTP_USER') && env('SMTP_PASS'));
}

const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64');
const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n');
const encHeader = (s) => '=?UTF-8?B?' + b64(String(s).replace(/[\r\n]+/g, ' ')) + '?=';
const noCRLF = (s) => String(s).replace(/[\r\n<>]+/g, '');

function buildMessage({ fromName, from, to, subject, text, html }) {
  const boundary = 'b_' + crypto.randomBytes(12).toString('hex');
  const domain = from.split('@')[1] || 'localhost';
  return [
    `From: ${encHeader(fromName)} <${noCRLF(from)}>`,
    `To: <${noCRLF(to)}>`,
    `Subject: ${encHeader(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(b64(text)),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(b64(html)),
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

// Sends one email. Resolves when the server accepts it; rejects on any SMTP error or timeout.
function sendMail({ to, subject, text, html, timeoutMs = 12000 }) {
  const host = env('SMTP_HOST');
  const port = Number(env('SMTP_PORT', '465'));
  const user = env('SMTP_USER');
  const pass = env('SMTP_PASS');
  const from = env('MAIL_FROM', user);
  const fromName = env('MAIL_FROM_NAME', 'The Growth Adda');
  const message = buildMessage({ fromName, from, to, subject, text, html });

  return new Promise((resolve, reject) => {
    const sock = tls.connect({ host, port, servername: host });
    let buf = '';
    let waiter = null;
    const timer = setTimeout(() => fail(new Error('SMTP timeout')), timeoutMs);

    function fail(e) { clearTimeout(timer); sock.destroy(); reject(e); }

    // Read one full (possibly multi-line) reply: "250-..." lines end with "250 ...".
    function reply() {
      return new Promise((res) => { waiter = res; drain(); });
    }
    function drain() {
      if (!waiter) return;
      const lines = buf.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i])) {
          const text = lines.slice(0, i + 1).join('\n');
          buf = lines.slice(i + 1).join('\r\n');
          const w = waiter; waiter = null;
          w({ code: Number(lines[i].slice(0, 3)), text });
          return;
        }
      }
    }
    sock.on('data', (d) => { buf += d.toString('utf8'); drain(); });
    sock.on('error', fail);

    async function cmd(line, okCodes) {
      if (line != null) sock.write(line + '\r\n');
      const r = await reply();
      if (!okCodes.includes(r.code)) {
        const shown = /^AUTH|^[A-Za-z0-9+/=]+$/.test(line || '') ? '(auth step)' : line;
        throw new Error(`SMTP ${r.code} after ${shown}: ${r.text.slice(0, 200)}`);
      }
      return r;
    }

    sock.once('secureConnect', async () => {
      try {
        await cmd(null, [220]);
        await cmd('EHLO ' + (from.split('@')[1] || 'localhost'), [250]);
        await cmd('AUTH LOGIN', [334]);
        await cmd(b64(user), [334]);
        await cmd(b64(pass), [235]);
        await cmd(`MAIL FROM:<${noCRLF(from)}>`, [250]);
        await cmd(`RCPT TO:<${noCRLF(to)}>`, [250, 251]);
        await cmd('DATA', [354]);
        await cmd(message + '\r\n.', [250]);
        sock.write('QUIT\r\n');
        clearTimeout(timer);
        sock.end();
        resolve();
      } catch (e) { fail(e); }
    });
  });
}

const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function accessEmail({ email, course }) {
  const site = env('SITE_URL', 'https://thegrowthadda.in').replace(/\/+$/, '');
  const link = `${site}/login.html?next=${encodeURIComponent('/learn.html?c=' + course.id)}`;
  const title = course.title || course.id;
  const live = /live/.test(course.id || '');
  const subject = `Your course is ready: ${title}`;
  const liveNote = live ? 'Live batch timing and the joining link will be sent on WhatsApp. Class recordings will appear in your account.' : '';
  const text = [
    `Namaste!`,
    ``,
    `Your course "${title}" is now unlocked.`,
    ...(live ? [liveNote] : []),
    ``,
    `How to watch:`,
    `1. Open: ${link}`,
    `2. Enter this email: ${email}`,
    `3. Type the 6-digit code we send you. No password needed.`,
    ``,
    `Need help? WhatsApp us: +91 80079 74088`,
    `— The Growth Adda`,
  ].join('\n');
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#f5f6fa;font-family:Arial,Helvetica,sans-serif;color:#1d2540">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6fa;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;padding:28px">
<tr><td>
<p style="margin:0 0 6px;font-size:13px;color:#8a90a6;font-weight:bold">THE GROWTH ADDA</p>
<h1 style="margin:0 0 14px;font-size:22px;line-height:1.3">🎉 Your course is ready</h1>
<p style="margin:0 0 18px;font-size:15px;line-height:1.6"><b>${escHtml(title)}</b> is now unlocked in your account.${live ? '<br>' + liveNote : ''}</p>
<p style="margin:0 0 22px"><a href="${escHtml(link)}" style="display:inline-block;background:#f2b63c;color:#1d2540;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:10px">${live ? 'Open my course →' : 'Start watching →'}</a></p>
<p style="margin:0 0 8px;font-size:14px;line-height:1.6">To log in, use this email: <b>${escHtml(email)}</b><br>We'll send you a 6-digit code. No password needed.</p>
<p style="margin:18px 0 0;font-size:13px;color:#8a90a6;line-height:1.6">Need help? WhatsApp us: <a href="https://wa.me/918007974088" style="color:#1d2540">+91 80079 74088</a></p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

// Note to the owners (ADMIN_EMAILS) that someone just got a course.
function enrollmentAlert({ email, course, phone, amount_paise, payment_id, source, granted_by, at = new Date() }) {
  const site = env('SITE_URL', 'https://thegrowthadda.in').replace(/\/+$/, '');
  const title = course.title || course.id;
  const paid = source === 'razorpay';
  const amount = amount_paise == null ? null : '₹' + (amount_paise / 100).toLocaleString('en-IN');
  const rows = [
    ['Course', title],
    ['Student email', email],
    ['Phone', phone || 'Nahi mila'],
    ['Amount', paid ? amount || 'Pata nahi' : 'Admin ne access diya (payment nahi)'],
    ...(payment_id ? [['Payment ID', payment_id]] : []),
    ...(granted_by && granted_by !== 'auto:price-match' ? [['Access diya', granted_by]] : []),
    ['Time', at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })],
  ];
  const subject = `Naya enrolment: ${title}${paid && amount ? ' · ' + amount : ''}`;
  const text = ['Course mein naya enrolment hua hai.', '', ...rows.map(([k, v]) => `${k}: ${v}`), '', `Admin: ${site}/admin.html`].join('\n');
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#f5f6fa;font-family:Arial,Helvetica,sans-serif;color:#1d2540">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6fa;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;padding:28px"><tr><td>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">Course mein naya enrolment hua hai</h1>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.5">
${rows.map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#6b7188;white-space:nowrap;vertical-align:top">${escHtml(k)}</td><td style="padding:6px 0;font-weight:bold;word-break:break-word">${escHtml(v)}</td></tr>`).join('\n')}
</table>
<p style="margin:20px 0 0"><a href="${escHtml(site)}/admin.html" style="color:#1d2540">Admin panel kholiye</a></p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

// Tender filing: one plain layout for the buyer's mail and the owners' alert.
const mailBox = (title, body) => `<!DOCTYPE html><html><body style="margin:0;background:#f5f6fa;font-family:Arial,Helvetica,sans-serif;color:#1d2540">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6fa;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;padding:28px"><tr><td>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${escHtml(title)}</h1>${body}</td></tr></table></td></tr></table></body></html>`;
const rupees = (p) => '₹' + ((p || 0) / 100).toLocaleString('en-IN');

function filingAlert({ service, tender, email, phone, amount_paise, payment_id }) {
  const rows = [['Kaam', service.title], ...(tender ? [['Tender', `${tender.title} (${tender.number})`]] : []), ['Amount', rupees(amount_paise)], ['Phone', phone || 'Abhi nahi bhara'], ['Email', email || 'Abhi nahi bhara'], ['Payment ID', payment_id]];
  const title = `Tender filing ka payment aaya: ${rupees(amount_paise)}`;
  return {
    subject: `${service.title} · ${rupees(amount_paise)}${phone ? ' · ' + phone : ''}`,
    text: [title, '', ...rows.map(([k, v]) => `${k}: ${v}`)].join('\n'),
    html: mailBox(title, rows.map(([k, v]) => `<p style="margin:0 0 8px;font-size:15px"><span style="color:#6b7188">${k}:</span> <b>${escHtml(v)}</b></p>`).join('')),
  };
}

function filingEmail({ service, tender, amount_paise, payment_id }) {
  const wa = 'https://wa.me/918007974088?text=' + encodeURIComponent(`Namaste, maine ${service.title} ka payment kar diya hai (${payment_id}). Mera tender number: ${tender ? tender.number : ''}`);
  const title = tender ? 'Payment mil gaya. Ab documents bhejiye.' : 'Payment mil gaya. Ab tender number bhejiye.';
  const lines = [`${service.title}, ${rupees(amount_paise)}. Payment ID: ${payment_id}`, (tender ? `Aapka tender: ${tender.title} (${tender.number}). WhatsApp par message kijiye. ` : 'WhatsApp par apna tender (bid) number bhejiye. ') + 'Kaunse documents lagenge, hum wahin bata denge.', 'Tender milne ki guarantee nahi hai. Faisla buyer karta hai.'];
  return {
    subject: `Payment mil gaya: ${service.title}`,
    text: [title, '', ...lines, '', 'WhatsApp: ' + wa, '', '— The Growth Adda'].join('\n'),
    html: mailBox(title, lines.map((l) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6">${escHtml(l)}</p>`).join('') + `<p style="margin:20px 0 0"><a href="${escHtml(wa)}" style="display:inline-block;background:#f2b63c;color:#1d2540;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:10px">WhatsApp par bhejiye</a></p>`),
  };
}

module.exports = { sendMail, mailConfigured, accessEmail, enrollmentAlert, filingAlert, filingEmail };
