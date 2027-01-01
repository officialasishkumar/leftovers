// Leftovers: the fridge's web server. One process on the Sprite, port 8080.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfig } from './lib/config.mjs';
import { makeGitHub, GitHubError } from './lib/github.mjs';
import { makeModel, makeBudget } from './lib/model.mjs';
import { makeStore } from './lib/store.mjs';
import { makeFridges, validLogin } from './lib/fridge.mjs';
import { makeHouse } from './lib/house.mjs';
import { check } from './lib/results.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, 'public');

const cfg = await loadConfig();
const store = makeStore(cfg.dataDir);
const github = makeGitHub(cfg.github);
// At most this many model calls, whoever is asking.
const budget = await makeBudget({
  hour: Number(process.env.LEFTOVERS_CALLS_PER_HOUR || 120),
  day: Number(process.env.LEFTOVERS_CALLS_PER_DAY || 400),
  month: Number(process.env.LEFTOVERS_CALLS_PER_MONTH || 3000),
}, store);
// The cook can change while the fridge runs: a model connector added or removed in
// the Fly.io dashboard is noticed within five minutes, with no restart.
const cook = { now: makeModel(cfg.model, budget) };
const model = {
  json: (...args) => cook.now.json(...args),
  get stats() { return cook.now.stats; },
  get names() { return cook.now.names; },
  get ready() { return cook.now.ready; },
};
const doorsOf = (c) => (c.model.doors || []).map((d) => d.base).join(' ');
setInterval(async () => {
  try {
    const next = await loadConfig();
    // a gateway that did not answer, or an empty list, changes nothing
    if (!next.onSprite || !next.model.doors?.length || doorsOf(next) === doorsOf(cfg)) return;
    cfg.model = next.model;
    cfg.connectors = next.connectors;
    cook.now = makeModel(cfg.model, budget);
    console.log(`the cook changed: model via ${cfg.connectors.map((c) => c.provider).join(', ')}`);
  } catch { /* look again in five minutes */ }
}, Number(process.env.LEFTOVERS_LOOK_EVERY || 300000)).unref();
const fridges = makeFridges({ github, model, store });
const house = await makeHouse({ cfg, store, budget, model });

// The night round closes the fridge when the contest's results are published
// (lib/results.mjs). Closed, it reads nothing, asks no model, and says so.
// To open it again: delete data/house/closed.json and restart the service.
let closed = await store.read('house', 'closed');
let looked = null;
setInterval(async () => { closed = await store.read('house', 'closed'); }, 20000).unref();
const CLOSED = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Leftovers · closed</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f3d98a;color:#2b2420;font:600 20px/1.5 ui-rounded,system-ui,sans-serif;text-align:center">
<main><h1 style="font-size:64px;margin:0">Closed</h1><p>Hack-mas is over. The fridge is unplugged.</p><a style="color:inherit" href="https://github.com/officialasishkumar/leftovers">the code</a></main></body></html>`;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
};

// A visitor may knock this often.
const knocks = new Map();
function allowed(ip, kind, perMinute) {
  const now = Date.now();
  const key = `${kind}:${ip}`;
  const hits = (knocks.get(key) || []).filter((t) => now - t < 60000);
  if (hits.length >= perMinute) return false;
  hits.push(now);
  knocks.set(key, hits);
  if (knocks.size > 5000) for (const k of knocks.keys()) if (!knocks.get(k).some((t) => now - t < 60000)) knocks.delete(k);
  return true;
}

function send(res, status, body, headers = {}) {
  const json = typeof body !== 'string' && !Buffer.isBuffer(body);
  const data = json ? JSON.stringify(body) : body;
  res.writeHead(status, {
    'Content-Type': json ? 'application/json' : 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...headers,
  });
  res.end(data);
}

async function body(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) throw new Error('too big');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    return {};
  }
}

async function file(res, rel, cache = 'public, max-age=300') {
  const target = path.join(PUBLIC, rel);
  if (!target.startsWith(PUBLIC)) return send(res, 404, 'not here');
  try {
    const data = await readFile(target);
    const type = TYPES[path.extname(target)] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' https://avatars.githubusercontent.com data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    });
    res.end(data);
  } catch {
    send(res, 404, 'not here');
  }
}

function trouble(res, err) {
  if (err instanceof GitHubError) {
    if (err.status === 404) return send(res, 404, { error: 'nobody' });
    if (err.message === 'rate limit') return send(res, 503, { error: 'busy' });
    return send(res, 502, { error: 'github' });
  }
  console.error(err);
  return send(res, 500, { error: 'broken' });
}

// The disk is the fridge's memory, and it is not endless.
const tidy = setInterval(() => {
  for (const [kind, most] of [['fridges', 1500], ['recipes', 4000], ['eulogies', 4000]]) store.prune(kind, most).catch(() => {});
}, 30 * 60000);
tidy.unref();

const safe = (s) => { try { return decodeURIComponent(s); } catch { return ''; } };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://fridge');
  if (closed && url.pathname !== '/healthz') {
    // a program asking gets the reason; a person gets the page
    if (url.pathname.startsWith('/api/')) return send(res, 410, { closed: true, at: closed.at, source: closed.source, quote: closed.quote, winners: closed.winners }, { 'Cache-Control': 'no-store' });
    res.writeHead(410, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return res.end(CLOSED);
  }
  const ip = req.headers['fly-client-ip'] || req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || '';
  // If this request is the one that woke the Sprite, say how long it had slept.
  const slept = house.knock();
  if (slept && cfg.onSprite) res.setHeader('X-Slept', String(slept));

  try {
    // Anyone may ask the fridge to look for the contest's results now instead of tonight.
    // It closes on its own evidence only (lib/results.mjs), and looks at most every ten minutes.
    if (req.method === 'POST' && url.pathname === '/api/results') {
      if (!allowed(ip, 'results', 3)) return send(res, 429, { error: 'slow' });
      if (!looked || Date.now() - looked.at > 600000) {
        const r = await check({ store, model });
        looked = { at: Date.now(), published: r.published, quote: r.quote || '', seen: r.seen };
        if (r.published) closed = await store.write('house', 'closed', { at: Date.now(), source: r.source, quote: r.quote, winners: r.winners });
      }
      return send(res, 200, looked, { 'Cache-Control': 'no-store' });
    }

    if (req.method === 'GET' && url.pathname === '/api/closed') return send(res, 200, { closed: false }, { 'Cache-Control': 'no-store' });

    if (req.method === 'GET' && url.pathname === '/api/house') {
      return send(res, 200, await house.report(), { 'Cache-Control': 'no-store' });
    }

    const open = /^\/api\/fridge\/([^/]+)(\/sniff)?$/.exec(url.pathname);
    if (req.method === 'GET' && open) {
      const login = safe(open[1]);
      if (!validLogin(login)) return send(res, 404, { error: 'nobody' });
      if (!allowed(ip, 'open', 20)) return send(res, 429, { error: 'slow' });
      if (open[2]) {
        const words = await fridges.sniff(login);
        return words ? send(res, 200, words, { 'Cache-Control': 'no-store' }) : send(res, 404, { error: 'closed' });
      }
      const fridge = await fridges.open(login);
      house.opened(fridge.owner.login);
      return send(res, 200, fridge, { 'Cache-Control': 'no-store' });
    }

    const back = /^\/api\/fridge\/([^/]+)\/behind\/(good|turning|fuzzy|fossil|frozen)$/.exec(url.pathname);
    if (req.method === 'POST' && back) {
      const login = safe(back[1]);
      if (!validLogin(login)) return send(res, 404, { error: 'nobody' });
      if (!allowed(ip, 'reach', 12)) return send(res, 429, { error: 'slow' });
      const more = await fridges.reach(login, back[2]);
      return more ? send(res, 200, more) : send(res, 404, { error: 'closed' });
    }

    const kept = /^\/api\/recipe\/([a-f0-9]{16})$/.exec(url.pathname);
    if (req.method === 'GET' && kept) {
      const card = await fridges.card(kept[1]);
      return card ? send(res, 200, card) : send(res, 404, { error: 'empty' });
    }

    if (req.method === 'POST' && url.pathname === '/api/cook') {
      if (!allowed(ip, 'cook', 8)) return send(res, 429, { error: 'slow' });
      const { user, boxes } = await body(req);
      if (!validLogin(user) || !Array.isArray(boxes) || !boxes.every((b) => typeof b === 'string' && b.length < 120)) {
        return send(res, 400, { error: 'empty' });
      }
      const card = await fridges.cook(user, boxes.slice(0, 3));
      return send(res, card.error ? 503 : 200, card);
    }

    if (req.method === 'POST' && url.pathname === '/api/bin') {
      if (!allowed(ip, 'bin', 12)) return send(res, 429, { error: 'slow' });
      const { user, box } = await body(req);
      if (!validLogin(user) || typeof box !== 'string' || box.length > 120) return send(res, 400, { error: 'empty' });
      const card = await fridges.bin(user, box);
      return send(res, card.error ? 404 : 200, card);
    }

    if (req.method === 'POST' && url.pathname === '/api/freeze') {
      if (!allowed(ip, 'freeze', 6)) return send(res, 429, { error: 'slow' });
      return send(res, 200, await house.freeze());
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'no');

    if (url.pathname === '/healthz') return send(res, 200, 'cold');
    if (url.pathname.startsWith('/assets/') || /\.(css|js|svg|png|jpg|webp|woff2|ico|txt|mp4)$/.test(url.pathname)) {
      // Fonts never change; the page's own code is checked again on every visit.
      return file(res, url.pathname.slice(1), url.pathname.endsWith('.woff2') ? 'public, max-age=31536000, immutable' : 'no-cache');
    }
    // Anything else is a fridge's own address: /torvalds opens that door.
    return file(res, 'index.html', 'no-cache');
  } catch (err) {
    return trouble(res, err);
  }
});

server.listen(cfg.port, '0.0.0.0', () => {
  console.log(
    `leftovers on :${cfg.port} · ${cfg.onSprite ? `sprite ${cfg.sprite}` : 'not on a sprite'} · github via ${cfg.github.via} · model via ${cfg.model.via}`,
  );
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => {
    await house.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
