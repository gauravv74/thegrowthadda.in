// Reads the UPI link out of Razorpay's QR image, so phone buyers get "open GPay / PhonePe / Paytm" buttons.
// Razorpay does not return the link itself on this account. Handles their clean, straight PNG only (not photos).
// Every block's error-correction bytes must check out, otherwise null (the page then shows only the QR picture).
const zlib = require('zlib');

function readPng(buf) {
  let p = 8, w, h, ch; const idat = [];
  while (p < buf.length) {
    const n = buf.readUInt32BE(p), t = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + n);
    if (t === 'IHDR') {
      w = d.readUInt32BE(0); h = d.readUInt32BE(4); ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[d[9]];
      if (d[8] !== 8 || !ch || d[12] || w * h > 9e6) throw new Error('png format');
    } else if (t === 'IDAT') idat.push(d);
    p += 12 + n;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), row = w * ch, px = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const a = x >= ch ? px[y * row + x - ch] : 0, b = y ? px[(y - 1) * row + x] : 0, c = x >= ch && y ? px[(y - 1) * row + x - ch] : 0;
      let add = 0;
      if (f === 1) add = a; else if (f === 2) add = b; else if (f === 3) add = (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[y * row + x] = raw[y * (row + 1) + 1 + x] + add;
    }
  }
  return { w, h, dark: (x, y) => { const i = y * row + x * ch; return ch < 3 ? px[i] < 110 : px[i] + px[i + 1] + px[i + 2] < 330; } };
}

// Finder pattern = dark:light:dark:light:dark runs of 1:1:3:1:1, on the row and on the column.
function finders(im) {
  const near = (r, u) => [1, 1, 3, 1, 1].every((k, i) => Math.abs(r[i] - k * u) <= u * 0.5), out = [];
  const cross = (x, y, u) => {
    const run = (dy, want) => { let n, yy = y; const r = []; for (const w of want) { n = 0; while (yy >= 0 && yy < im.h && im.dark(x, yy) === w) { n++; yy += dy; } r.push(n); } return r; };
    const up = run(-1, [true, false, true]), dn = run(1, [true, false, true]);
    const r = [up[2], up[1], up[0] + dn[0] - 1, dn[1], dn[2]];
    return near(r, u) ? y + (dn[0] - up[0]) / 2 : null;
  };
  for (let y = 0; y < im.h; y++) {
    const r = []; let start = 0;
    for (let x = 1; x <= im.w; x++) {
      if (x < im.w && im.dark(x, y) === im.dark(x - 1, y)) continue;
      r.push([start, x - start, im.dark(x - 1, y)]); start = x;
      const l = r.slice(-5); if (l.length < 5 || !l[4][2]) continue;
      const u = l.reduce((s, v) => s + v[1], 0) / 7; if (u < 2 || !near(l.map((v) => v[1]), u)) continue;
      const cx = l[2][0] + l[2][1] / 2, cy = cross(Math.floor(cx), y, u);
      if (cy != null && !out.some((o) => Math.hypot(o.x - cx, o.y - cy) < u * 3)) out.push({ x: cx, y: cy + 0.5, u });
    }
  }
  return out;
}

const ALIGN = { 2: [18], 3: [22], 4: [26], 5: [30], 6: [34], 7: [22, 38], 8: [24, 42], 9: [26, 46], 10: [28, 50], 11: [30, 54], 12: [32, 58], 13: [34, 62] };
// version → { L, M, Q, H: [ec bytes per block, blocks, data bytes, blocks with one more data byte] }
const BLOCKS = {
  5: { L: [26, 1, 108, 0], M: [24, 2, 43, 0], Q: [18, 2, 15, 2], H: [22, 2, 11, 2] }, 6: { L: [18, 2, 68, 0], M: [16, 4, 27, 0], Q: [24, 4, 19, 0], H: [28, 4, 15, 0] },
  7: { L: [20, 2, 78, 0], M: [18, 4, 31, 0], Q: [18, 2, 14, 4], H: [26, 4, 13, 1] }, 8: { L: [24, 2, 97, 0], M: [22, 2, 38, 2], Q: [22, 4, 18, 2], H: [26, 4, 14, 2] },
  9: { L: [30, 2, 116, 0], M: [22, 3, 36, 2], Q: [20, 4, 16, 4], H: [24, 4, 12, 4] }, 10: { L: [18, 2, 68, 2], M: [26, 4, 43, 1], Q: [24, 6, 19, 2], H: [28, 6, 15, 2] },
  11: { L: [20, 4, 81, 0], M: [30, 1, 50, 4], Q: [28, 4, 22, 4], H: [24, 3, 12, 8] }, 12: { L: [24, 2, 92, 2], M: [22, 6, 36, 2], Q: [26, 4, 20, 6], H: [28, 7, 14, 4] },
  13: { L: [26, 4, 107, 0], M: [22, 8, 37, 1], Q: [24, 8, 20, 4], H: [22, 12, 11, 4] },
};
const MASK = [(r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => ((r * c) % 2) + ((r * c) % 3), (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2];
const EXP = [], LOG = []; for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11d; }
const clean = (block, ec) => { for (let i = 0; i < ec; i++) { let s = 0; for (const b of block) s = (s ? EXP[(LOG[s] + i) % 255] : 0) ^ b; if (s) return false; } return true; };

function readQr(png) {
  const im = readPng(png), f = finders(im);
  // Data can look like a finder pattern, so take the three that form a straight, square corner.
  let tl, tr; for (const a of f) for (const b of f) for (const c of f) if (b.x > a.x && c.y > a.y && Math.abs(b.y - a.y) < a.u && Math.abs(c.x - a.x) < a.u && Math.abs(b.x - a.x - (c.y - a.y)) < a.u * 2 && (!tl || b.x - a.x > tr.x - tl.x)) { tl = a; tr = b; }
  if (!tl) return null;
  const u = (tl.u + tr.u) / 2, x0 = tl.x, y0 = tl.y;
  const n = Math.round((tr.x - x0) / u) + 7, v = (n - 17) / 4, tab = BLOCKS[v]; if (!tab) return null;
  const step = (tr.x - x0) / (n - 7);
  const at = (r, c) => (im.dark(Math.floor(x0 + (c - 3) * step), Math.floor(y0 + (r - 3) * step)) ? 1 : 0);
  let fmt = 0; [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]].forEach(([r, c]) => { fmt = (fmt << 1) | at(r, c); });
  fmt = (fmt ^ 0x5412) >> 10;
  const mask = MASK[fmt & 7], [ec, n1, size, n2] = tab[{ 1: 'L', 0: 'M', 3: 'Q', 2: 'H' }[fmt >> 3]];
  const al = [6, ...ALIGN[v]], last = al[al.length - 1];
  const fixed = (r, c) => (r < 9 && c < 9) || (r < 9 && c >= n - 8) || (r >= n - 8 && c < 9) || r === 6 || c === 6 || (v >= 7 && ((r < 6 && c >= n - 11) || (c < 6 && r >= n - 11))) ||
    al.some((a) => al.some((b) => !((a === 6 && b === 6) || (a === 6 && b === last) || (a === last && b === 6)) && Math.abs(r - a) < 3 && Math.abs(c - b) < 3));
  const bits = [];
  for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) {
    if (c === 6) c--;
    for (let i = 0; i < n; i++) { const r = up ? n - 1 - i : i; for (const k of [c, c - 1]) if (!fixed(r, k)) bits.push(at(r, k) ^ (mask(r, k) === 0 ? 1 : 0)); }
  }
  const total = n1 * (size + ec) + n2 * (size + 1 + ec), code = []; for (let i = 0; i < total; i++) code.push(parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2));
  const blocks = Array.from({ length: n1 + n2 }, () => []); let p = 0;
  for (let i = 0; i <= size; i++) blocks.forEach((b, k) => { if (i < size || k >= n1) b.push(code[p++]); });
  const data = blocks.flatMap((b) => b.slice());
  for (let i = 0; i < ec; i++) blocks.forEach((b) => b.push(code[p++]));
  if (!blocks.every((b) => clean(b, ec))) return null;
  const s = data.map((b) => b.toString(2).padStart(8, '0')).join(''); let q = 0; const take = (k) => parseInt(s.slice(q, (q += k)), 2);
  const AN = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:'; const bytes = [];
  const put = (t) => bytes.push(...Buffer.from(t));
  for (;;) {
    const m = s.length - q < 4 ? 0 : take(4); if (!m) break;
    if (m === 4) { let k = take(v < 10 ? 8 : 16); while (k--) bytes.push(take(8)); }
    else if (m === 2) { let k = take(v < 10 ? 9 : 11); for (; k > 1; k -= 2) { const t = take(11); put(AN[Math.floor(t / 45)] + AN[t % 45]); } if (k) put(AN[take(6)]); }
    else if (m === 1) { let k = take(v < 10 ? 10 : 12); for (; k > 2; k -= 3) put(String(take(10)).padStart(3, '0')); if (k) put(String(take(k === 2 ? 7 : 4)).padStart(k, '0')); }
    else return null;
  }
  return Buffer.from(bytes).toString('utf8');
}

module.exports = { readQr };
