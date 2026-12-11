#!/usr/bin/env node
/**
 * Sync live ongoing GeM tenders into The Growth Adda (/api/tender-ingest).
 *
 * Uses headless Chromium (Playwright) because bidplus.gem.gov.in serves a
 * JavaScript bot-challenge that blocks plain HTTP fetch().
 *
 * What it fetches (all from GeM's own /all-bids-data endpoint, same as the public page):
 *   1. Browse pages: ongoing bids, filter byType (default "product" = normal bids,
 *      no reverse auctions), sort "Bid-End-Date-Oldest" (the page's own default).
 *   2. Keyword searches (GEM_SEARCH_TERMS): full-text search for our category words,
 *      so subscribers' categories are covered even beyond the browse pages.
 *
 * GeM rate-limits by IP (HTTP 403 after bursts). Requests are paced, and a 403 triggers
 * a cooldown and one retry. If it persists, the run stops and saves what it already has.
 *
 * Usage:
 *   TGA_INGEST_TOKEN=tga_... node tools/sync-gem-tenders.js
 *
 * Env vars (all optional):
 *   TGA_SITE_URL      default https://thegrowthadda.peerpays.in
 *   GEM_SYNC_PAGES    browse pages to fetch, default 30 (max 100)
 *   GEM_BY_TYPE       GeM bid-type filter, default "product"  (values: all, product, service, bidToRA, custom, boq, rcbid, gt, lt, st)
 *   GEM_SORT          default "Bid-End-Date-Oldest"
 *   GEM_SEARCH_TERMS  comma list of keywords to search; "" disables. Default below.
 *   GEM_SEARCH_PAGES  pages per keyword, default 2
 *   GEM_PAGE_DELAY_MS delay between requests, default 3000
 *   DRY_RUN           "1" = fetch from GeM but do not post to the site
 */
'use strict';

const { chromium } = require('playwright');

const SITE_URL = (process.env.TGA_SITE_URL || 'https://thegrowthadda.peerpays.in').replace(/\/+$/, '');
const TOKEN = (process.env.TGA_INGEST_TOKEN || '').trim();
const MAX_PAGES = Math.max(1, Math.min(100, Number(process.env.GEM_SYNC_PAGES) || 30));
const BY_TYPE = (process.env.GEM_BY_TYPE || 'product').trim();
const SORT = (process.env.GEM_SORT || 'Bid-End-Date-Oldest').trim();
const SEARCH_TERMS = (process.env.GEM_SEARCH_TERMS !== undefined
  ? process.env.GEM_SEARCH_TERMS
  : 'chair,almirah,laptop,printer,cctv,surgical,air conditioner,uniform,stationery,housekeeping')
  .split(',').map((s) => s.trim()).filter(Boolean);
const SEARCH_PAGES = Math.max(1, Math.min(10, Number(process.env.GEM_SEARCH_PAGES) || 2));
const PAGE_DELAY_MS = Math.max(1000, Number(process.env.GEM_PAGE_DELAY_MS) || 3000);
const DRY_RUN = process.env.DRY_RUN === '1';

const GEM_URL = 'https://bidplus.gem.gov.in/all-bids';
const BATCH_SIZE = 100; // /api/tender-ingest accepts up to 100 bids per request
const HTTP_TIMEOUT_MS = 30000;
const COOLDOWN_MS = 120000; // after a GeM 403

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetry(label, fn, { attempts = 3, baseDelayMs = 2000 } = {}) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn(i);
    } catch (err) {
      lastErr = err;
      if (i < attempts) {
        const wait = baseDelayMs * i;
        console.warn(`[gem-sync] ${label} failed (attempt ${i}/${attempts}): ${err.message}. Retrying in ${wait}ms...`);
        await sleep(wait);
      }
    }
  }
  throw lastErr;
}

async function ingestRequest(body) {
  const res = await fetch(`${SITE_URL}/api/tender-ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-TGA-Token': TOKEN },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 300) }; }
  if (!res.ok) {
    const err = new Error(`Ingest HTTP ${res.status}: ${data.error || data.raw || text.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function verifyToken() {
  console.log(`[gem-sync] Verifying ingest token against ${SITE_URL}/api/tender-ingest...`);
  await withRetry('Token ping', () => ingestRequest({ action: 'ping' }), { attempts: 2, baseDelayMs: 1500 });
  console.log('[gem-sync] Token verified OK.');
}

async function postBatch(bids) {
  return withRetry('Post batch', () => ingestRequest({ action: 'bids', bids, where: null }), { attempts: 3, baseDelayMs: 2500 });
}

// One GeM listing request, made from inside the browser session so GeM's cookies and challenge pass.
// Returns { docs } or throws { status } (403 = rate limited).
async function gemRequest(page, { csrf, pageNum, byType, sort, searchBid }) {
  if (!csrf) throw Object.assign(new Error('no CSRF token captured'), { status: 'no-csrf' });
  const result = await page.evaluate(async ({ csrf, pageNum, byType, sort, searchBid }) => {
    const payload = JSON.stringify({
      page: pageNum,
      param: { searchBid: searchBid || '', searchType: 'fullText' },
      filter: { bidStatusType: 'ongoing_bids', byType, highBidValue: '', byEndDate: { from: '', to: '' }, sort },
    });
    const res = await fetch('/all-bids-data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
      body: new URLSearchParams({ payload, csrf_bd_gem_nk: csrf }),
    });
    if (!res.ok) return { status: res.status };
    try { return { docs: (await res.json())?.response?.response?.docs || [] }; } catch { return { status: 'bad-json' }; }
  }, { csrf, pageNum, byType, sort, searchBid });
  if (result.status) {
    const err = new Error(`HTTP ${result.status}`);
    err.status = result.status;
    throw err;
  }
  return result.docs;
}

// Fetch with pacing; on 403, cool down once and retry; a second 403 aborts the run.
// Re-open the GeM page to re-establish the browser session (used when GeM resets it mid-run).
async function reestablish(page, state) {
  console.warn('[gem-sync] Browser session reset by GeM; reloading the listing page...');
  await sleep(10000);
  const ready = page.waitForResponse((r) => r.url().includes('/all-bids-data') && r.status() === 200, { timeout: 60000 });
  await page.goto(GEM_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await ready;
  await sleep(2000);
}

async function paced(page, state, args) {
  await sleep(PAGE_DELAY_MS);
  try {
    return await gemRequest(page, { ...args, csrf: state.csrf });
  } catch (err) {
    if (/Failed to fetch|Execution context was destroyed|Target closed/i.test(err.message)) {
      await reestablish(page, state);
      return gemRequest(page, { ...args, csrf: state.csrf });
    }
    if (err.status !== 403) throw err;
    console.warn(`[gem-sync] GeM 403 (rate limit). Cooling down ${COOLDOWN_MS / 1000}s...`);
    state.rateLimited++;
    await sleep(COOLDOWN_MS);
    return gemRequest(page, { ...args, csrf: state.csrf }); // throws again if still limited
  }
}

async function fetchGeMBids() {
  const browser = await chromium.launch({
    headless: true,
    args: ['--disable-blink-features=AutomationControlled', '--no-sandbox', '--disable-dev-shm-usage'],
  });

  const collected = new Map(); // bid_id -> doc
  const state = { rateLimited: 0, aborted: false, csrf: null };
  const capture = (docs) => {
    let added = 0;
    for (const doc of docs) {
      const id = Array.isArray(doc.b_id) ? doc.b_id[0] : (doc.b_id || doc.id);
      if (id && !collected.has(String(id))) { collected.set(String(id), doc); added++; }
    }
    return added;
  };

  try {
    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 800 },
      locale: 'en-IN',
    });
    const page = await context.newPage();
    // Skip heavy static assets to keep CI runs fast
    await page.route('**/*', (route) => {
      const type = route.request().resourceType();
      if (type === 'image' || type === 'font' || type === 'media') return route.abort();
      return route.continue();
    });

    // The page's own listing request carries the CSRF token GeM expects; capture it from there.
    page.on('request', (req) => {
      if (req.url().includes('/all-bids-data') && req.method() === 'POST') {
        const t = new URLSearchParams(req.postData() || '').get('csrf_bd_gem_nk');
        if (t) state.csrf = t;
      }
    });

    // Load the page once so GeM's challenge and cookies are set in this browser session.
    await withRetry('GeM initial load', async () => {
      const ready = page.waitForResponse((r) => r.url().includes('/all-bids-data') && r.status() === 200, { timeout: 60000 });
      await page.goto(GEM_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await ready;
    }, { attempts: 3, baseDelayMs: 4000 });
    if (!state.csrf) throw new Error('Could not capture GeM CSRF token from the page');
    console.log('[gem-sync] CSRF token captured from page session.');

    // 1) Browse pages
    let browsed = 0;
    for (let p = 1; p <= MAX_PAGES && !state.aborted; p++) {
      let docs;
      try {
        docs = await paced(page, state, { pageNum: p, byType: BY_TYPE, sort: SORT });
      } catch (err) {
        console.warn(`[gem-sync] Browse page ${p} failed (${err.message}); stopping browse.`);
        state.aborted = err.status === 403;
        break;
      }
      if (!docs.length) { console.log(`[gem-sync] Browse page ${p}: no more results.`); break; }
      const added = capture(docs);
      browsed = p;
      console.log(`[gem-sync] Browse ${p}/${MAX_PAGES}: ${docs.length} docs (+${added} new)`);
    }

    // 2) Keyword searches for our categories
    for (const term of SEARCH_TERMS) {
      if (state.aborted) break;
      for (let p = 1; p <= SEARCH_PAGES; p++) {
        let docs;
        try {
          docs = await paced(page, state, { pageNum: p, byType: BY_TYPE, sort: SORT, searchBid: term });
        } catch (err) {
          console.warn(`[gem-sync] Search "${term}" page ${p} failed (${err.message}); stopping searches.`);
          state.aborted = err.status === 403;
          break;
        }
        if (!docs.length) break;
        const added = capture(docs);
        console.log(`[gem-sync] Search "${term}" p${p}: ${docs.length} docs (+${added} new)`);
        if (docs.length < 10) break; // last page for this term
      }
    }

    return { docs: [...collected.values()], browsed, rateLimited: state.rateLimited, aborted: state.aborted };
  } finally {
    await browser.close();
  }
}

async function main() {
  if (!DRY_RUN && !TOKEN) {
    console.error('Error: TGA_INGEST_TOKEN is required (create one in /admin.html -> Tenders).');
    console.error('Or run with DRY_RUN=1 to test fetching from GeM without posting.');
    process.exit(1);
  }

  console.log(`[gem-sync] Starting (browsePages=${MAX_PAGES}, byType=${BY_TYPE}, sort=${SORT}, searches=${SEARCH_TERMS.length}x${SEARCH_PAGES}, dryRun=${DRY_RUN}, target=${SITE_URL})`);

  if (!DRY_RUN) await verifyToken(); // fail fast on a bad token or URL

  const { docs: allDocs, browsed, rateLimited, aborted } = await fetchGeMBids();
  console.log(`[gem-sync] Collected ${allDocs.length} unique bids (browse pages: ${browsed}, GeM rate-limit hits: ${rateLimited}${aborted ? ', run stopped early by rate limit' : ''}).`);

  if (!allDocs.length) {
    console.error('[gem-sync] No bids collected.');
    process.exit(1);
  }

  if (DRY_RUN) {
    const sample = allDocs.slice(0, 3).map((d) => ({
      bid_number: Array.isArray(d.b_bid_number) ? d.b_bid_number[0] : d.b_bid_number,
      title: Array.isArray(d.bd_category_name) ? d.bd_category_name[0] : d.bd_category_name,
      end_at: Array.isArray(d.final_end_date_sort) ? d.final_end_date_sort[0] : d.final_end_date_sort,
    }));
    console.log('[gem-sync] DRY_RUN=1, sample bids:', JSON.stringify(sample, null, 2));
    return;
  }

  let totalSaved = 0, totalUpdated = 0, totalSkipped = 0, failedBatches = 0;
  for (let i = 0; i < allDocs.length; i += BATCH_SIZE) {
    const batchNum = Math.floor(i / BATCH_SIZE) + 1;
    try {
      const r = await postBatch(allDocs.slice(i, i + BATCH_SIZE));
      totalSaved += r.saved || 0;
      totalUpdated += r.updated || 0;
      totalSkipped += r.skipped || 0;
      console.log(`[gem-sync] Batch ${batchNum}: saved=${r.saved}, updated=${r.updated}, skipped=${r.skipped}`);
    } catch (err) {
      failedBatches++;
      console.error(`[gem-sync] Batch ${batchNum} failed after retries: ${err.message}`);
    }
  }

  console.log(`[gem-sync] Done! saved=${totalSaved}, updated=${totalUpdated}, skipped=${totalSkipped}, failedBatches=${failedBatches}`);
  if (failedBatches > 0) process.exit(1);
}

main().catch((err) => {
  console.error('[gem-sync] Fatal:', err);
  process.exit(1);
});
