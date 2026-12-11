#!/usr/bin/env node
/**
 * GeM Tender Sync Worker — small HTTP server meant to run on an Indian VPS
 * (e.g. Oracle Cloud Mumbai, AWS Mumbai, DigitalOcean Bangalore) or your Mac.
 *
 * Triggered by /admin.html -> "Sync Bids Now" (via /api/admin -> SYNC_WORKER_URL)
 * and optionally on an automatic interval (SYNC_INTERVAL_HOURS).
 *
 * Env vars:
 *   SYNC_WORKER_SECRET  (required) shared Bearer secret matching Vercel's SYNC_WORKER_SECRET
 *   TGA_INGEST_TOKEN    (required) tga_... token from /admin.html -> Tenders
 *   TGA_SITE_URL        default: https://thegrowthadda.peerpays.in
 *   PORT                default: 4040
 *   SYNC_INTERVAL_HOURS optional auto-sync interval in hours (e.g. 4); 0 = manual only
 */
'use strict';

const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const PORT = Number(process.env.PORT) || 4040;
const SECRET = (process.env.SYNC_WORKER_SECRET || '').trim();
const INGEST_TOKEN = (process.env.TGA_INGEST_TOKEN || '').trim();
const SITE_URL = (process.env.TGA_SITE_URL || 'https://thegrowthadda.peerpays.in').replace(/\/+$/, '');
const INTERVAL_HOURS = Math.max(0, Number(process.env.SYNC_INTERVAL_HOURS) || 0);
const SCRIPT = path.join(__dirname, 'sync-gem-tenders.js');

if (!SECRET || !INGEST_TOKEN) {
  console.error('Error: SYNC_WORKER_SECRET and TGA_INGEST_TOKEN are required.');
  process.exit(1);
}

const state = {
  running: false,
  startedAt: null,
  finishedAt: null,
  exitCode: null,
  lastLines: [],
  params: null,
};

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function pushLog(chunk) {
  const lines = String(chunk).split(/\r?\n/).filter(Boolean);
  for (const l of lines) {
    state.lastLines.push(l);
    if (state.lastLines.length > 30) state.lastLines.shift();
  }
}

function startSync({ pages = 30, byType = 'product', searchPages = 2 } = {}) {
  if (state.running) return { started: false, alreadyRunning: true, state };
  state.running = true;
  state.startedAt = new Date().toISOString();
  state.finishedAt = null;
  state.exitCode = null;
  state.lastLines = [];
  state.params = { pages, byType, searchPages };

  const child = spawn(process.execPath, [SCRIPT], {
    env: {
      ...process.env,
      TGA_INGEST_TOKEN: INGEST_TOKEN,
      TGA_SITE_URL: SITE_URL,
      GEM_SYNC_PAGES: String(Math.max(1, Math.min(100, Number(pages) || 30))),
      GEM_BY_TYPE: String(byType || 'product'),
      GEM_SEARCH_PAGES: String(Math.max(1, Math.min(5, Number(searchPages) || 2))),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout.on('data', (d) => { process.stdout.write(d); pushLog(d); });
  child.stderr.on('data', (d) => { process.stderr.write(d); pushLog(d); });
  child.on('close', (code) => {
    state.running = false;
    state.exitCode = code;
    state.finishedAt = new Date().toISOString();
    console.log(`[sync-worker] Sync finished with exit code ${code}`);
  });
  child.on('error', (err) => {
    state.running = false;
    state.exitCode = -1;
    state.finishedAt = new Date().toISOString();
    pushLog(`Spawn error: ${err.message}`);
  });

  return { started: true, alreadyRunning: false, state };
}

function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { resolve({}); }
    });
  });
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/health') {
    return send(res, 200, { ok: true, running: state.running });
  }
  if (!safeEqual(req.headers.authorization, 'Bearer ' + SECRET)) {
    return send(res, 401, { error: 'Unauthorized' });
  }
  if (req.method === 'GET' && url.pathname === '/status') {
    return send(res, 200, { ok: true, ...state });
  }
  if (req.method === 'POST' && url.pathname === '/sync') {
    const body = await readJson(req);
    const r = startSync(body);
    return send(res, r.alreadyRunning ? 200 : 202, { ok: true, ...r });
  }
  send(res, 404, { error: 'Not found' });
}).listen(PORT, () => {
  console.log(`[sync-worker] Listening on :${PORT} (target=${SITE_URL}, interval=${INTERVAL_HOURS}h)`);
  if (INTERVAL_HOURS > 0) {
    setInterval(() => {
      console.log('[sync-worker] Scheduled sync starting...');
      startSync({ pages: 30, byType: 'product', searchPages: 2 });
    }, INTERVAL_HOURS * 3600e3);
  }
});
