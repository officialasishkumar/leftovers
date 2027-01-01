// The running server notices a model connector that is added later.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('a connector added while the fridge runs is picked up, and a silent gateway changes nothing', async (t) => {
  // a stand-in for the Sprites gateway
  let connections = [{ provider: 'openrouter', id: 'or1', gateway_base_url: 'http://127.0.0.1:9/openrouter/or1' }];
  let answering = true;
  const gateway = http.createServer((req, res) => {
    if (!answering) { res.destroy(); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ available: [], restricted: [], connections }));
  });
  await new Promise((r) => gateway.listen(0, '127.0.0.1', r));
  const port = 8900 + Math.floor(Math.random() * 90);
  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), LEFTOVERS_GATEWAY: `http://127.0.0.1:${gateway.address().port}/list`, LEFTOVERS_LOOK_EVERY: '400', LEFTOVERS_DATA: await mkdtemp(path.join(tmpdir(), 'leftovers-')), LEFTOVERS_MODEL_BASE: '', LEFTOVERS_MODEL_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let said = '';
  server.stdout.on('data', (d) => { said += d; });
  server.stderr.on('data', (d) => { said += d; });
  t.after(() => { server.kill('SIGKILL'); gateway.closeAllConnections?.(); gateway.close(); });

  const house = async () => (await fetch(`http://127.0.0.1:${port}/api/house`)).json();
  for (let i = 0; i < 40 && !said.includes('leftovers on'); i += 1) await sleep(100);
  assert.deepEqual((await house()).connectors, ['openrouter']);

  connections = [...connections, { provider: 'gemini', id: 'g1', gateway_base_url: 'http://127.0.0.1:9/gemini/g1' }];
  for (let i = 0; i < 30 && !said.includes('the cook changed'); i += 1) await sleep(100);
  assert.deepEqual((await house()).connectors, ['openrouter', 'gemini']);
  assert.match(said, /the cook changed: model via openrouter, gemini/);

  // the gateway goes quiet, then comes back with nothing: the cook stays
  answering = false;
  await sleep(900);
  assert.deepEqual((await house()).connectors, ['openrouter', 'gemini']);
  answering = true;
  connections = [];
  await sleep(900);
  assert.deepEqual((await house()).connectors, ['openrouter', 'gemini']);
});
