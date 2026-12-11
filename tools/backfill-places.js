// One-off: give saved tenders that have no location the place read from their buyer's name
// (e.g. "Energy Department Uttar Pradesh" → Uttar Pradesh). New bids get this on save (api/_tenders.js addPlace).
//   node tools/backfill-places.js           → dry run: counts only
//   node tools/backfill-places.js --write   → update the rows
const fs = require('fs');
const path = require('path');
for (const line of fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split('\n')) {
  const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const { db, q } = require('../api/_lib');
const C = require('../api/_categories');

(async () => {
  const write = process.argv.includes('--write');
  const rows = [];
  for (let off = 0; ; off += 1000) {
    const part = await db(`tenders?select=bid_id,ministry,department,states,cities,state,city&states=eq.${q('{}')}&order=bid_id.asc&limit=1000&offset=${off}`);
    rows.push(...part);
    if (part.length < 1000) break;
  }
  const todo = [];
  for (const r of rows) {
    const p = C.placeFromBuyer(r.ministry, r.department);
    if (p) todo.push({ bid_id: r.bid_id, states: [p.state], cities: p.city ? [p.city] : [], state: r.state || p.state, city: r.city || p.city || null });
  }
  const by = todo.reduce((m, t) => ((m[t.states[0]] = (m[t.states[0]] || 0) + 1), m), {});
  console.log(`${rows.length} tenders without a place, ${todo.length} get one from the buyer name`);
  console.log(Object.entries(by).sort((a, b) => b[1] - a[1]).map(([s, n]) => `  ${n}  ${s}`).join('\n'));
  if (!write) return console.log('Dry run. Add --write to update.');
  let done = 0;
  for (const t of todo) {
    const { bid_id, ...body } = t;
    await db(`tenders?bid_id=eq.${bid_id}`, { method: 'PATCH', prefer: 'return=minimal', body });
    if (++done % 100 === 0) console.log(done);
  }
  console.log('Updated', done);
})().catch((e) => { console.error(e.message); process.exit(1); });
