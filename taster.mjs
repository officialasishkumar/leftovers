// The taster: a second, disposable Sprite. It fetches a leftover and finds out
// whether it still holds together, so that a stranger's repository never sits
// on the fridge's own disk. It has no connectors and holds nothing worth taking.
//
//   node taster.mjs            listens on :8090, POST /taste {"full":"owner/repo","branch":"main","sizeKb":120}

import http from 'node:http';
import { taste } from './lib/taste.mjs';

const PORT = Number(process.env.PORT || 8090);
let busy = false;

http.createServer(async (req, res) => {
  const say = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.method === 'GET' && req.url === '/healthz') return say(200, { ok: true, busy });
  if (req.method !== 'POST' || req.url !== '/taste') return say(404, { error: 'no' });
  if (busy) return say(429, { error: 'one spoon at a time' });
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 2000) return say(413, { error: 'too big' }); }
  let ask;
  try { ask = JSON.parse(raw); } catch { return say(400, { error: 'not json' }); }
  busy = true;
  try {
    return say(200, await taste(String(ask.full || ''), { branch: String(ask.branch || ''), sizeKb: Number(ask.sizeKb) || 0 }));
  } catch (err) {
    return say(500, { error: String(err.message || err).slice(0, 200) });
  } finally {
    busy = false;
  }
}).listen(PORT, '0.0.0.0', () => console.log(`taster on :${PORT}`));
