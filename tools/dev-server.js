#!/usr/bin/env node
// Local dev server: serves the static site and runs /api/*.js like Vercel does.
// No installs needed. Usage:  node tools/dev-server.js   (reads .env, port 3000 or $PORT)
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;

// Load .env (KEY=VALUE lines) without overriding real env vars.
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain', '.mp4': 'video/mp4' };
const BLOCK = /^\/(\.env|\.git|api\/_|tools\/|supabase\/)/;

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let p = decodeURIComponent(url.pathname);
  console.log(req.method, p);

  if (p.startsWith('/api/')) {
    const name = p.slice(5).replace(/\.js$/, '');
    const file = path.join(ROOT, 'api', name + '.js');
    if (!/^[a-z0-9-]+$/.test(name) || !fs.existsSync(file)) { res.statusCode = 404; return res.end('{"error":"Not found"}'); }
    try {
      delete require.cache[require.resolve(file)];
      delete require.cache[require.resolve(path.join(ROOT, 'api', '_lib.js'))];
      return await require(file)(req, res);
    } catch (e) { console.error(e); res.statusCode = 500; return res.end('{"error":"dev server"}'); }
  }

  if (BLOCK.test(p) || p.includes('..')) { res.statusCode = 404; return res.end('Not found'); }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  fs.readFile(file, (err, data) => {
    if (err) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.end(data);
  });
}).listen(PORT, () => console.log(`The Growth Adda dev server → http://localhost:${PORT}`));
