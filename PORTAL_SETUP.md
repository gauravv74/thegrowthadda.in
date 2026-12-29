# Course Portal — Setup (Hinglish)

Buyer course khareedta hai → usi email se login (6-digit email code) → sirf kharide hue courses dekh sakta hai.

| Page | Kaam |
|---|---|
| `/login.html` | Email OTP login (koi password nahi) |
| `/my-courses.html` | Mere courses + baaki courses "Kharidein" button. `?buy=<course-id>` se seedha checkout khulta hai |
| `/learn.html?c=<course-id>` | Video player + lessons. Jo buyer nahi hai, usko 🔒 lock + buy button dikhta hai |
| `/admin.html` | Course/lesson add karo, kisi bhi email ko manual access do/hatao, unmatched payments match karo |

Backend: Vercel `/api/*` functions (koi npm install nahi) + Supabase (login + database) + Razorpay Orders + Oracle Object Storage (private videos, 2 ghante ke signed link).

---

## 1. Supabase (free) — ~10 min
1. supabase.com → New project (region: Mumbai).
2. **SQL Editor** → `supabase/schema.sql` paste karo → Run.
3. **Authentication → Sign In / Providers → Email**: enabled rakho. "Confirm email" ON rehne do.
4. **Authentication → Email Templates → Magic Link**: body mein code dikhane ke liye ye line add karo:
   `<h2>Aapka login code: {{ .Token }}</h2>`
5. **Authentication → URL Configuration**: Site URL = `https://thegrowthadda.in`, Redirect URLs mein `https://thegrowthadda.in/**`, `https://thegrowthadda.peerpays.in/**` (purana link, chalne do) aur `http://localhost:3000/**` add karo.
6. Free plan ka built-in email sirf ~2-3 emails/hour bhejta hai. Live chalane se pehle **Authentication → SMTP** mein apna SMTP daalo (Brevo free: 300 emails/day, ya Resend free).
7. **Project Settings → API** se URL, `anon` key, `service_role` key lo → `.env` mein (neeche).

## 2. Razorpay
1. Dashboard ko **Test Mode** pe rakho → Account & Settings → API Keys → Test key generate.
2. Webhook (Test mode mein bhi alag se): Account & Settings → Webhooks → Add
   - URL: `https://thegrowthadda.peerpays.in/api/razorpay-webhook`
   - Events: `payment.captured`, `order.paid`
   - Secret: koi bhi lamba random text → wahi `.env` mein `RAZORPAY_WEBHOOK_SECRET`.
3. Sab test ho jaye tab Live keys + Live webhook banao aur Vercel env mein replace karo.

**Purane Payment Buttons (landing pages)**: unka payment bhi webhook pe aata hai. Agar amount exactly ek published course ki price se match kare (jaise ₹999 → GeM Recorded), payer ke email ko woh course apne aap mil jata hai. Nahi to `/admin.html → Unmatched payments` mein aata hai, ek click mein access do.

## 3. Oracle Cloud videos (free 20 GB, 10 TB/month bandwidth)
1. Storage → Buckets → Create bucket (e.g. `tga-courses`), **Visibility: Private**.
2. Videos upload karo, folder jaisa naam rakho: `gem-recorded/01-intro.mp4`. MP4 (H.264 + AAC), 720p, "faststart" best hai.
3. Profile → User settings → **Customer Secret Keys** → Generate → Access key + Secret (secret ek hi baar dikhta hai).
4. Namespace: Tenancy details mein "Object Storage Namespace". Region code e.g. `ap-mumbai-1`.
5. `OCI_S3_ENDPOINT = https://<namespace>.compat.objectstorage.<region>.oraclecloud.com`
6. Admin → Lessons mein "Video key" = `gem-recorded/01-intro.mp4`.

Protection: bucket private hai; video link sirf login + purchase check ke baad milta hai, 2 ghante mein expire. Player pe buyer ka email watermark ghoomta rehta hai (screen recording share karne se rokne ke liye). 100% download-proof koi bhi free setup nahi hota.

## 4. `.env` (local) aur Vercel env vars
`.env.example` ko copy karke `.env` banao, values bharo. **`.env` kabhi commit/chat mein mat daalna** (`.gitignore` mein hai).
`ADMIN_EMAILS` = jo emails `/admin.html` khol sakein (e.g. tumhara aur Gaurav ka), comma se.

Vercel: Project → Settings → Environment Variables → wahi saare naam/values → Redeploy.

## 5. Local test
```bash
node tools/dev-server.js
```
→ http://localhost:3000/login.html (Razorpay test card: 4111 1111 1111 1111, koi bhi future date/CVV, ya UPI `success@razorpay`).

## Deploy
Ye files commit karke push karo (Vercel auto-deploy). `.vercelignore` `supabase/`, `tools/`, `.env` ko upload hone se rokta hai.

## Course access email
Jab bhi kisi ko course ka access milta hai (payment, webhook ya admin se manual), use "Your course is ready" email jaata hai, login link ke saath.
Vercel → Settings → Environment Variables mein ye daalo: `SMTP_HOST=smtp.hostinger.com`, `SMTP_PORT=465`, `SMTP_USER=contact@thegrowthadda.in`, `SMTP_PASS=<Hostinger app password>`, `MAIL_FROM_NAME=The Growth Adda`, `SITE_URL=https://thegrowthadda.peerpays.in`.
SMTP_PASS na ho toh access phir bhi milta hai, bas email nahi jaata.

## Recorded course Pay button
gem-recorded-course.html ke Pay buttons ab `/my-courses.html?buy=gem-recorded` pe jaate hain: login → Razorpay → course turant unlock + email.
