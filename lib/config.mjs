// Where the outside world is.
//
// On a Sprite there are no keys. The agent asks the Sprites gateway which
// connectors it may use and calls those URLs with no Authorization header.
// Off a Sprite (a laptop), set the LEFTOVERS_* variables yourself.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
// The Sprites gateway. (LEFTOVERS_GATEWAY points the tests at a stand-in.)
const GATEWAY_LIST = process.env.LEFTOVERS_GATEWAY || 'http://sprite.internal/v1/gateway/list';

// Model connectors the cook can speak to, best first. Every one that is connected is used, in this order.
const MODEL_PROVIDERS = ['gemini', 'openrouter', 'openai'];

async function gatewayList() {
  try {
    const res = await fetch(GATEWAY_LIST, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function pick(list, names) {
  const connections = list?.connections || [];
  for (const name of names) {
    const hit = connections.find((c) => (c.provider || c.type || '').toLowerCase() === name);
    if (hit) return hit;
  }
  return null;
}

async function spriteName() {
  if (process.env.SPRITE_NAME) return process.env.SPRITE_NAME;
  try {
    const { stdout } = await run('hostname', [], { timeout: 1000 });
    return stdout.trim();
  } catch {
    return '';
  }
}

export async function loadConfig() {
  const env = process.env;
  const list = await gatewayList();
  const onSprite = Boolean(list);
  const github = pick(list, ['github']);
  let doors = MODEL_PROVIDERS.map((name) => pick(list, [name]))
    .filter((c) => c?.gateway_base_url)
    .map((c) => ({ provider: c.provider.toLowerCase(), base: c.gateway_base_url, connector: c.id || c.connection_id || '', devKey: '' }));
  const byHand = Boolean(env.LEFTOVERS_MODEL_BASE);
  if (byHand) {
    doors = [{ provider: (env.LEFTOVERS_MODEL_PROVIDER || '').toLowerCase(), base: env.LEFTOVERS_MODEL_BASE, connector: '', devKey: onSprite ? '' : env.LEFTOVERS_MODEL_KEY || '' }];
  }
  const first = doors[0];

  return {
    onSprite,
    sprite: onSprite ? await spriteName() : '',
    port: Number(env.PORT || 8080),
    dataDir: env.LEFTOVERS_DATA || new URL('../data/', import.meta.url).pathname,
    github: {
      base: env.LEFTOVERS_GITHUB_BASE || github?.gateway_base_url || 'https://api.github.com',
      // Only ever set on a laptop. On a Sprite the gateway adds the credential.
      devToken: onSprite ? '' : env.LEFTOVERS_GITHUB_TOKEN || '',
      via: github ? 'connector' : 'direct',
      connector: github?.id || github?.connection_id || '',
    },
    model: {
      base: first?.base || '',
      // Only ever set on a laptop. On a Sprite the gateway adds the credential.
      devKey: first?.devKey || '',
      name: env.LEFTOVERS_MODEL || '',
      provider: first?.provider || '',
      via: !first ? 'none' : byHand ? 'direct' : 'connector',
      connector: first?.connector || '',
      doors,
    },
    connectors: (list?.connections || []).map((c) => ({
      provider: c.provider || c.type || '',
      id: c.id || c.connection_id || '',
    })),
  };
}
